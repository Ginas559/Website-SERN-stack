const test = require("node:test");
const assert = require("node:assert/strict");
const auditLogModel = require("../../src/models/auditLogModel");
const { sanitize, prepareSnapshot, getRequestContext, getAdminAuditLogs, record, recordBestEffort } = require("../../src/services/auditLogService");

test("audit log sanitizes credentials case-insensitively and recursively", () => {
    const result = sanitize({
        name: "Admin",
        PASSWORD_HASH: "secret",
        nested: { refresh_token: "refresh", safe: true },
        items: [{ OTP: "123456" }],
    });

    assert.deepEqual(result, {
        name: "Admin",
        PASSWORD_HASH: "[REDACTED]",
        nested: { refresh_token: "[REDACTED]", safe: true },
        items: [{ OTP: "[REDACTED]" }],
    });
});

test("audit log rejects oversized snapshots", () => {
    assert.throws(
        () => prepareSnapshot({ payload: "x".repeat(20001) }),
        /vượt quá kích thước/
    );
});

test("audit log extracts request IP and user agent", () => {
    const context = getRequestContext({
        ip: "127.0.0.1",
        socket: { remoteAddress: "10.0.0.1" },
        get: (name) => name === "user-agent" ? "test-agent" : undefined,
    });

    assert.deepEqual(context, { ipAddress: "127.0.0.1", userAgent: "test-agent" });
});

test("audit log skips unchanged status snapshots for user, book, and discount", async () => {
    const originalCreate = auditLogModel.create;
    let createCalls = 0;
    auditLogModel.create = async () => {
        createCalls += 1;
        return { id: 1 };
    };

    try {
        for (const details of [
            { action: "BLOCK_USER", entityType: "USER", entityId: "user-1", beforeData: { isDelete: 1 }, afterData: { isDelete: 1 } },
            { action: "ARCHIVE_BOOK", entityType: "BOOK", entityId: "book-1", beforeData: { isDelete: 1 }, afterData: { isDelete: 1 } },
            { action: "RESTORE_DISCOUNT", entityType: "DISCOUNT", entityId: "discount-1", beforeData: { isDelete: 0 }, afterData: { isDelete: 0 } },
        ]) {
            const result = await record({ user: { id: "admin-id" }, ip: "127.0.0.1", socket: {}, get: () => "test-agent" }, details);
            assert.equal(result, null);
        }
        assert.equal(createCalls, 0);
    } finally {
        auditLogModel.create = originalCreate;
    }
});

test("audit log forwards a transaction executor to the model", async () => {
    const originalCreate = auditLogModel.create;
    const transaction = { id: "tx-1" };
    let receivedExecutor;
    auditLogModel.create = async (details, executor) => {
        receivedExecutor = executor;
        return details;
    };

    try {
        await record({ user: { id: "admin-id" }, ip: "127.0.0.1", socket: {}, get: () => "test-agent" }, {
            action: "UPDATE_BOOK",
            entityType: "BOOK",
            entityId: 1,
            beforeData: { price: 100 },
            afterData: { price: 120 },
        }, transaction);
        assert.equal(receivedExecutor, transaction);
    } finally {
        auditLogModel.create = originalCreate;
    }
});
test("audit log best-effort mode does not fail business flow when persistence fails", async () => {
    const originalCreate = auditLogModel.create;
    auditLogModel.create = async () => {
        throw new Error("database unavailable");
    };

    try {
        const result = await recordBestEffort({ user: { id: "admin-id" }, ip: "127.0.0.1", socket: {}, get: () => "test-agent" }, {
            action: "UPDATE_BOOK",
            entityType: "BOOK",
            entityId: 1,
            beforeData: { price: 100 },
            afterData: { price: 120 },
        });
        assert.equal(result, null);
    } finally {
        auditLogModel.create = originalCreate;
    }
});

test("audit log rejects an inverted date range before querying the database", async () => {
    await assert.rejects(
        () => getAdminAuditLogs({ from: "2026-12-05", to: "2026-12-04" }),
        /Ngày bắt đầu không được lớn hơn/
    );
});

test("audit log handles empty snapshots", async () => {
    const originalCreate = auditLogModel.create;
    auditLogModel.create = async (details) => details;
    try {
        const result = await record({ user: {}, ip: null, socket: {}, get: () => null }, {
            action: "CREATE_BOOK",
            entityType: "BOOK",
            entityId: 1,
            afterData: null,
        });
        assert.equal(result.beforeData, null);
        assert.equal(result.afterData, null);
    } finally {
        auditLogModel.create = originalCreate;
    }
});

test("audit log validates pagination and returns paginated rows", async () => {
    const originalFindAll = auditLogModel.findAll;
    auditLogModel.findAll = async (query) => {
        assert.equal(query.page, 2);
        assert.equal(query.limit, 5);
        return { rows: [{ id: 1 }], total: 6 };
    };

    try {
        const result = await getAdminAuditLogs({ page: 2, limit: 5, action: "UPDATE_BOOK" });
        assert.deepEqual(result.pagination, { page: 2, limit: 5, total: 6, totalPages: 2 });
        assert.deepEqual(result.data, [{ id: 1 }]);
        await assert.rejects(() => getAdminAuditLogs({ page: 0 }), /Giá trị phân trang không hợp lệ/);
        await assert.rejects(() => getAdminAuditLogs({ limit: 101 }), /Giá trị phân trang không hợp lệ/);
    } finally {
        auditLogModel.findAll = originalFindAll;
    }
});
