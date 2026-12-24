const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const branchService = require("../../src/services/branchService");
const branchInventoryService = require("../../src/services/branchInventoryService");
const branchModel = require("../../src/models/branchModel");
const userModel = require("../../src/models/userModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const bookModel = require("../../src/models/bookModel");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const orderModel = require("../../src/models/orderModel");
const auditLogService = require("../../src/services/auditLogService");
const auditLogModel = require("../../src/models/auditLogModel");
const ghnService = require("../../src/services/ghnService");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const auditRequest = {
    ip: "127.0.0.1",
    user: { id: 1 },
    get: () => "node-test-agent"
};

function stubGhnLocation() {
    stubs.stub(ghnService, "getDistricts", async () => ([{ districtId: 1462, districtName: "Quận 7" }]));
    stubs.stub(ghnService, "getWards", async () => ([{ wardCode: "20707", wardName: "Phường Tân Phú" }]));
}

function createTransactionFakes() {
    const events = [];
    const state = { committed: false, rolledBack: false };
    class FakeTransaction {
        async begin() { events.push("begin"); }
        async commit() { state.committed = true; events.push("commit"); }
        async rollback() { state.rolledBack = true; events.push("rollback"); }
    }
    stubs.stub(sql, "connect", async () => ({}));
    stubs.stub(sql, "Transaction", FakeTransaction);
    return { events, state, FakeTransaction };
}

function stubAuditRecorders({ record, recordBestEffort } = {}) {
    if (record) stubs.stub(auditLogService, "record", record);
    if (recordBestEffort) stubs.stub(auditLogService, "recordBestEffort", recordBestEffort);
}

function stubBranchReads(branch, { onLock = null } = {}) {
    stubs.stub(branchModel, "findById", async (id) => {
        assert.equal(id, 7);
        return branch;
    });
    stubs.stub(branchModel, "findByIdForUpdate", async (id, transaction) => {
        assert.equal(id, 7);
        assert.ok(transaction);
        if (onLock) onLock();
        return branch;
    });
}

describe("Unit: branch audit trail", () => {
    it("records CREATE_BRANCH with the created snapshot when an admin creates a branch", async () => {
        stubGhnLocation();
        stubs.stub(branchModel, "findByCode", async () => null);
        stubs.stub(branchModel, "create", async (payload) => ({
            id: 12,
            code: payload.code,
            name: payload.name,
            is_active: payload.isActive,
            is_default: 0,
            isDelete: 0,
            district_id: payload.districtId,
            ward_code: payload.wardCode
        }));
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (req, details) => {
                records.push({ req, details });
                return null;
            }
        });

        const created = await branchService.adminCreateBranch({
            code: "cn-12",
            name: "Chi nhánh Quận 7",
            address: "12 Nguyễn Văn Linh",
            provinceId: 202,
            districtId: 1462,
            wardCode: "20707"
        }, auditRequest);

        assert.equal(created.id, 12);
        assert.equal(records.length, 1);
        assert.equal(records[0].req, auditRequest);
        const { action, entityType, entityId, beforeData, afterData } = records[0].details;
        assert.equal(action, "CREATE_BRANCH");
        assert.equal(entityType, "BRANCH");
        assert.equal(entityId, 12);
        assert.equal(beforeData, undefined);
        assert.deepEqual(afterData, {
            id: 12,
            code: "CN-12",
            name: "Chi nhánh Quận 7",
            districtId: 1462,
            wardCode: "20707",
            lat: null,
            lng: null,
            isActive: false,
            isDefault: 0,
            isDelete: 0
        });
    });

    it("writes no audit record when the caller omits the request context", async () => {
        stubGhnLocation();
        stubs.stub(branchModel, "findByCode", async () => null);
        stubs.stub(branchModel, "create", async (payload) => ({ id: 13, code: payload.code, isActive: payload.isActive }));
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (req, details) => {
                records.push(details);
                return null;
            }
        });

        const created = await branchService.adminCreateBranch({
            code: "cn-13",
            name: "Chi nhánh không ghi log",
            address: "13 Lê Duẩn",
            provinceId: 202,
            districtId: 1462
        });

        assert.equal(created.id, 13);
        assert.equal(records.length, 0);
    });

    it("records ACTIVATE_BRANCH inside the update transaction before commit", async () => {
        const { events, state, FakeTransaction } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async (transaction) => {
            events.push("lock-books");
            assert.ok(transaction instanceof FakeTransaction);
        });
        stubs.stub(branchInventoryModel, "syncBooksTotalQuantityForBranch", async (branchId, transaction) => {
            events.push("sync-total");
            assert.ok(transaction instanceof FakeTransaction);
        });
        const locked = {
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi",
            district_id: 1462, ward_code: "20707", is_active: 0, is_default: 0, isDelete: 0
        };
        stubBranchReads(locked, { onLock: () => events.push("branch-lock") });
        stubs.stub(branchModel, "countVerifiedManagers", async () => 1);
        stubs.stub(branchModel, "update", async (id, fields, transaction) => {
            events.push("update");
            assert.ok(transaction instanceof FakeTransaction);
            return { ...locked, is_active: 1 };
        });
        const records = [];
        stubAuditRecorders({
            record: async (req, details, transaction) => {
                events.push("audit");
                assert.ok(transaction instanceof FakeTransaction);
                records.push(details);
                return null;
            }
        });

        const updated = await branchService.adminUpdateBranch(7, { isActive: true }, auditRequest);

        assert.equal(updated.is_active, 1);
        assert.deepEqual(events, ["begin", "lock-books", "branch-lock", "update", "sync-total", "audit", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(records.length, 1);
        assert.equal(records[0].action, "ACTIVATE_BRANCH");
        assert.equal(records[0].entityId, 7);
        assert.equal(records[0].beforeData.isActive, 0);
        assert.equal(records[0].afterData.isActive, 1);
    });

    it("labels a profile-only edit as UPDATE_BRANCH and skips the stock locks", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async () => events.push("lock-books"));
        stubs.stub(branchInventoryModel, "syncBooksTotalQuantityForBranch", async () => events.push("sync-total"));
        const locked = {
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi",
            district_id: 1462, ward_code: "20707", is_active: 1, is_default: 0, isDelete: 0
        };
        stubBranchReads(locked, { onLock: () => events.push("branch-lock") });
        stubs.stub(branchModel, "update", async (_id, fields) => {
            events.push("update");
            return { ...locked, ...fields };
        });
        const records = [];
        stubAuditRecorders({ record: async (_req, details) => { events.push("audit"); records.push(details); return null; } });

        await branchService.adminUpdateBranch(7, { name: "Chi nhánh Đổi Tên" }, auditRequest);

        assert.deepEqual(events, ["begin", "branch-lock", "update", "audit", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(records[0].action, "UPDATE_BRANCH");
        assert.equal(records[0].beforeData.name, "Chi nhánh Củ Chi");
        assert.equal(records[0].afterData.name, "Chi nhánh Đổi Tên");
        assert.equal(records[0].beforeData.isActive, 1);
    });

    it("records DEACTIVATE_BRANCH when a branch is switched off", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async () => events.push("lock-books"));
        stubs.stub(branchInventoryModel, "syncBooksTotalQuantityForBranch", async () => events.push("sync-total"));
        const locked = {
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi",
            district_id: 1462, ward_code: null, is_active: 1, is_default: 0, isDelete: 0
        };
        stubBranchReads(locked, { onLock: () => events.push("branch-lock") });
        let employeeQueryCount = 0;
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => {
            events.push("list-employees");
            employeeQueryCount += 1;
            return employeeQueryCount === 1
                ? ["employee-1"]
                : ["employee-1", "employee-2"];
        });
        stubs.stub(branchModel, "update", async (_id, fields) => {
            events.push("update");
            return { ...locked, is_active: fields.isActive ? 1 : 0 };
        });
        stubs.stub(chatEventPublisher, "revokeUserSockets", (userIds) => {
            assert.equal(state.committed, true);
            events.push(`revoke-sockets:${userIds.join(",")}`);
        });
        const records = [];
        stubAuditRecorders({ record: async (_req, details) => { events.push("audit"); records.push(details); return null; } });

        await branchService.adminUpdateBranch(7, { isActive: false }, auditRequest);

        assert.equal(records[0].action, "DEACTIVATE_BRANCH");
        assert.equal(records[0].beforeData.isActive, 1);
        assert.equal(records[0].afterData.isActive, 0);
        assert.deepEqual(events, [
            "list-employees",
            "begin",
            "lock-books",
            "branch-lock",
            "update",
            "sync-total",
            "audit",
            "commit",
            "revoke-sockets:employee-1",
            "list-employees",
            "revoke-sockets:employee-2"
        ]);
        assert.equal(state.committed, true);
    });

    it("does not revoke Employee sockets when branch deactivation rolls back", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async () => {});
        stubs.stub(branchInventoryModel, "syncBooksTotalQuantityForBranch", async () => {});
        const activeBranch = {
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi",
            district_id: 1462, is_active: 1, is_default: 0, isDelete: 0
        };
        stubBranchReads(activeBranch);
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => ["employee-1"]);
        stubs.stub(branchModel, "update", async () => {
            throw new Error("branch update failed");
        });
        stubs.stub(chatEventPublisher, "revokeUserSockets", () => {
            events.push("revoke-sockets");
        });

        await assert.rejects(
            () => branchService.adminUpdateBranch(7, { isActive: false }, auditRequest),
            /branch update failed/
        );

        assert.equal(state.rolledBack, true);
        assert.equal(state.committed, false);
        assert.equal(events.includes("revoke-sockets"), false);
    });

    it("writes no audit record for an update when the caller omits the request context", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async () => events.push("lock-books"));
        stubBranchReads({
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi", is_active: 1, is_default: 0, isDelete: 0
        }, { onLock: () => events.push("branch-lock") });
        stubs.stub(branchModel, "update", async (_id, fields) => {
            events.push("update");
            return fields;
        });
        const records = [];
        stubAuditRecorders({ record: async (_req, details) => { events.push("audit"); records.push(details); return null; } });

        await branchService.adminUpdateBranch(7, { name: "Không ghi log" });

        assert.equal(records.length, 0);
        assert.equal(events.includes("audit"), false);
        assert.equal(state.committed, true);
        assert.deepEqual(events, ["begin", "branch-lock", "update", "commit"]);
    });

    it("does not audit an activation that fails the verified-Manager guard", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchInventoryModel, "lockAllBooksForStockUpdate", async () => events.push("lock-books"));
        stubBranchReads({
            id: 7, code: "CN07", name: "Chi nhánh Củ Chi", is_active: 0, is_default: 0, isDelete: 0
        });
        stubs.stub(branchModel, "countVerifiedManagers", async () => 0);
        stubs.stub(branchModel, "update", async () => {
            events.push("update");
            return {};
        });
        const records = [];
        stubAuditRecorders({ record: async (_req, details) => { records.push(details); return null; } });

        await assert.rejects(
            () => branchService.adminUpdateBranch(7, { isActive: true }, auditRequest),
            (error) => {
                assert.equal(error.statusCode, 409);
                assert.equal(error.code, "BRANCH_MANAGER_REQUIRED");
                return true;
            }
        );

        assert.equal(records.length, 0);
        assert.equal(events.includes("update"), false);
        assert.equal(state.rolledBack, true);
        assert.equal(state.committed, false);
    });

    it("records ARCHIVE_BRANCH inside the delete transaction before commit", async () => {
        const { events, state, FakeTransaction } = createTransactionFakes();
        const branch = {
            id: 9, code: "CN09", name: "Chi nhánh tạm dừng",
            district_id: 1458, ward_code: null, is_active: 0, is_default: 0, isDelete: 0
        };
        stubs.stub(branchModel, "findByIdForUpdate", async (id, transaction) => {
            events.push("branch-lock");
            assert.ok(transaction instanceof FakeTransaction);
            assert.equal(id, 9);
            return branch;
        });
        stubs.stub(branchModel, "findInternalStaffForUpdate", async () => null);
        stubs.stub(orderAssignmentModel, "findUnfinishedByBranchId", async () => null);
        stubs.stub(orderModel, "findNonterminalByBranchId", async () => null);
        stubs.stub(branchModel, "getTotalStockByBranch", async () => 0);
        stubs.stub(branchModel, "softDelete", async (_id, transaction) => {
            events.push("soft-delete");
            assert.ok(transaction instanceof FakeTransaction);
            return { ...branch, isDelete: true };
        });
        const records = [];
        stubAuditRecorders({
            record: async (req, details, transaction) => {
                events.push("audit");
                assert.ok(transaction instanceof FakeTransaction);
                records.push({ req, details });
                return null;
            }
        });

        const deleted = await branchService.adminDeleteBranch(9, auditRequest);

        assert.equal(deleted.isDelete, true);
        assert.deepEqual(events, ["begin", "branch-lock", "soft-delete", "audit", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(records[0].req, auditRequest);
        assert.equal(records[0].details.action, "ARCHIVE_BRANCH");
        assert.equal(records[0].details.beforeData.isDelete, 0);
        assert.equal(records[0].details.afterData.isDelete, true);
    });

    it("does not audit a deletion that is blocked by remaining stock", async () => {
        const { events, state } = createTransactionFakes();
        stubs.stub(branchModel, "findByIdForUpdate", async () => {
            events.push("branch-lock");
            return { id: 9, code: "CN09", name: "Chi nhánh còn sách", is_active: 0, is_default: 0, isDelete: 0 };
        });
        stubs.stub(branchModel, "findInternalStaffForUpdate", async () => null);
        stubs.stub(orderAssignmentModel, "findUnfinishedByBranchId", async () => null);
        stubs.stub(orderModel, "findNonterminalByBranchId", async () => null);
        stubs.stub(branchModel, "getTotalStockByBranch", async () => 3);
        stubs.stub(branchModel, "softDelete", async () => {
            events.push("soft-delete");
            return {};
        });
        const records = [];
        stubAuditRecorders({ record: async (_req, details) => { records.push(details); return null; } });

        await assert.rejects(() => branchService.adminDeleteBranch(9, auditRequest), (error) => error.statusCode === 400);

        assert.equal(records.length, 0);
        assert.equal(events.includes("soft-delete"), false);
        assert.equal(state.rolledBack, true);
    });
});

describe("Unit: branch stock audit trail", () => {
    function setupStock({ previous = { branch_id: 7, book_id: 150, quantity: 5 }, isActive = 1 } = {}) {
        const calls = { setStock: [] };
        stubs.stub(branchModel, "findById", async () => ({ id: 7, code: "CN07", name: "Chi nhánh Củ Chi", is_active: isActive }));
        stubs.stub(bookModel, "findById", async () => ({ id: 150, title: "Audit Test Book", quantity: 5 }));
        stubs.stub(branchInventoryModel, "getStockByBranch", async (branchId, bookId) => {
            assert.deepEqual([branchId, bookId], [7, 150]);
            return previous;
        });
        stubs.stub(branchInventoryModel, "setStock", async (branchId, bookId, quantity) => {
            calls.setStock.push([branchId, bookId, quantity]);
            return { branch_id: branchId, book_id: bookId, quantity, total_quantity: 15 };
        });
        return calls;
    }

    it("records UPDATE_BRANCH_STOCK with the previous and new branch quantity", async () => {
        setupStock();
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (req, details) => {
                records.push({ req, details });
                return null;
            }
        });

        const result = await branchInventoryService.updateBranchBookStock(7, 150, 0, auditRequest);

        assert.equal(result.quantity, 0);
        assert.equal(result.total_quantity, 15);
        assert.equal(records.length, 1);
        assert.equal(records[0].req, auditRequest);
        const { action, entityType, entityId, beforeData, afterData } = records[0].details;
        assert.equal(action, "UPDATE_BRANCH_STOCK");
        assert.equal(entityType, "BRANCH");
        assert.equal(entityId, 7);
        assert.deepEqual(beforeData, { branchId: 7, bookId: 150, bookTitle: "Audit Test Book", quantity: 5 });
        assert.deepEqual(afterData, { branchId: 7, bookId: 150, bookTitle: "Audit Test Book", quantity: 0 });
    });

    it("records a null previous quantity when the branch had no stock row for the book", async () => {
        setupStock({ previous: null });
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (_req, details) => {
                records.push(details);
                return null;
            }
        });

        await branchInventoryService.updateBranchBookStock("7", "150", "4", auditRequest);

        assert.equal(records.length, 1);
        assert.equal(records[0].beforeData.quantity, null);
        assert.equal(records[0].afterData.quantity, 4);
    });

    it("rejects a stock write on an inactive branch before touching stock or the audit log", async () => {
        const calls = setupStock({ isActive: 0 });
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (_req, details) => {
                records.push(details);
                return null;
            }
        });

        await assert.rejects(
            () => branchInventoryService.updateBranchBookStock(7, 150, 5, auditRequest),
            (error) => {
                assert.equal(error.statusCode, 409);
                assert.equal(error.code, "BRANCH_NOT_ACTIVE");
                return true;
            }
        );

        assert.deepEqual(calls.setStock, []);
        assert.equal(records.length, 0);
    });

    it("skips the extra stock read and audit write when no request context is given", async () => {
        const calls = setupStock();
        let readPrevious = false;
        stubs.stub(branchInventoryModel, "getStockByBranch", async () => {
            readPrevious = true;
            return { quantity: 5 };
        });
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (_req, details) => {
                records.push(details);
                return null;
            }
        });

        const result = await branchInventoryService.updateBranchBookStock(7, 150, 9);

        assert.equal(result.quantity, 9);
        assert.deepEqual(calls.setStock, [[7, 150, 9]]);
        assert.equal(readPrevious, false);
        assert.equal(records.length, 0);
    });

    it("keeps the stock saved when the audit insert itself fails", async () => {
        const calls = setupStock();
        stubs.stub(auditLogModel, "create", async () => {
            throw new Error("audit table unavailable");
        });

        const result = await branchInventoryService.updateBranchBookStock(7, 150, 2, auditRequest);

        assert.equal(result.quantity, 2);
        assert.deepEqual(calls.setStock, [[7, 150, 2]]);
    });

    it("rejects an invalid quantity before touching stock or the audit log", async () => {
        const calls = setupStock();
        const records = [];
        stubAuditRecorders({
            recordBestEffort: async (_req, details) => {
                records.push(details);
                return null;
            }
        });

        await assert.rejects(
            () => branchInventoryService.updateBranchBookStock(7, 150, -1, auditRequest),
            (error) => error.statusCode === 400
        );

        assert.equal(calls.setStock.length, 0);
        assert.equal(records.length, 0);
    });
});
