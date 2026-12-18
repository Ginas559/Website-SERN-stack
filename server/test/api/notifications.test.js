const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const notificationService = require("../../src/services/notificationService");
const notificationModel = require("../../src/models/notificationModel");
const notificationEventPublisher = require("../../src/realtime/notificationEventPublisher");
const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

const ROLES = ["Customer", "Employee", "Manager", "Admin"];

function token(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });
}

function stubUser(id, role) {
    stubs.stub(userModel, "findStatusById", async () => ({
        id,
        role,
        branch_id: role === "Employee" ? 4 : null,
        isDelete: 0,
        isVerified: 1
    }));
    return token(id, role);
}

describe("API: Notifications REST endpoints", () => {
    it("requires authentication on every endpoint", async () => {
        const endpoints = [
            ["get", "/api/notifications"],
            ["get", "/api/notifications/unread-count"],
            ["patch", "/api/notifications/read-all"],
            ["patch", "/api/notifications/9/read"]
        ];
        for (const [method, path] of endpoints) {
            const response = await request(app)[method](path);
            assert.equal(response.status, 401, `${method.toUpperCase()} ${path}`);
        }
    });

    it("denies the Shipper role on every endpoint", async () => {
        const shipperToken = stubUser("shipper-1", "Shipper");
        let serviceCalls = 0;
        stubs.stub(notificationService, "getMyNotifications", async () => {
            serviceCalls += 1;
            return {};
        });
        stubs.stub(notificationService, "getUnreadCount", async () => {
            serviceCalls += 1;
            return {};
        });
        stubs.stub(notificationService, "markAllAsRead", async () => {
            serviceCalls += 1;
            return {};
        });
        stubs.stub(notificationService, "markAsRead", async () => {
            serviceCalls += 1;
            return {};
        });

        const endpoints = [
            ["get", "/api/notifications"],
            ["get", "/api/notifications/unread-count"],
            ["patch", "/api/notifications/read-all"],
            ["patch", "/api/notifications/9/read"]
        ];
        for (const [method, path] of endpoints) {
            const response = await request(app)[method](path)
                .set("Authorization", `Bearer ${shipperToken}`);
            assert.equal(response.status, 403, `${method.toUpperCase()} ${path}`);
        }
        assert.equal(serviceCalls, 0);
    });

    it("serves the authenticated user for all four roles and endpoints", async () => {
        const calls = [];
        stubs.stub(notificationService, "getMyNotifications", async (userId, query) => {
            calls.push(["list", userId, query]);
            return { notifications: [], unreadCount: 0, total: 0, page: 1, limit: 10, totalPages: 0 };
        });
        stubs.stub(notificationService, "getUnreadCount", async (userId) => {
            calls.push(["unread", userId]);
            return { unreadCount: 2 };
        });
        stubs.stub(notificationService, "markAllAsRead", async (userId) => {
            calls.push(["read-all", userId]);
            return { updatedCount: 2, unreadCount: 0, readAt: "2026-12-18T00:00:00.000Z" };
        });
        stubs.stub(notificationService, "markAsRead", async (userId, id) => {
            calls.push(["read", userId, id]);
            return { notification: { id: 9, userId }, unreadCount: 0 };
        });

        for (const role of ROLES) {
            const userId = `user-${role}`;
            const bearer = stubUser(userId, role);

            const list = await request(app)
                .get("/api/notifications?page=2&limit=5")
                .set("Authorization", `Bearer ${bearer}`);
            assert.equal(list.status, 200, `${role} list`);
            assert.equal(list.body.status, "success");

            const unread = await request(app)
                .get("/api/notifications/unread-count")
                .set("Authorization", `Bearer ${bearer}`);
            assert.equal(unread.status, 200, `${role} unread-count`);
            assert.deepEqual(unread.body.data, { unreadCount: 2 });

            const readAll = await request(app)
                .patch("/api/notifications/read-all")
                .set("Authorization", `Bearer ${bearer}`);
            assert.equal(readAll.status, 200, `${role} read-all`);
            assert.equal(readAll.body.data.updatedCount, 2);

            const readOne = await request(app)
                .patch("/api/notifications/9/read")
                .set("Authorization", `Bearer ${bearer}`);
            assert.equal(readOne.status, 200, `${role} read one`);
            assert.equal(readOne.body.data.notification.id, 9);
        }

        assert.deepEqual(calls.map((call) => call[0]), ROLES.flatMap(() => [
            "list", "unread", "read-all", "read"
        ]));
        assert.deepEqual(calls[0][2], { page: "2", limit: "5" });
        assert.equal(calls[3][2], "9");
        for (let roleIndex = 0; roleIndex < ROLES.length; roleIndex += 1) {
            const expectedUser = `user-${ROLES[roleIndex]}`;
            for (let offset = 0; offset < 4; offset += 1) {
                assert.equal(calls[roleIndex * 4 + offset][1], expectedUser);
            }
        }
    });

    it("keeps one user's notification invisible to another user", async () => {
        const ownerId = "11111111-1111-4111-8111-111111111111";
        const intruderId = "22222222-2222-4222-8222-222222222222";
        const ownerToken = stubUser(ownerId, "Customer");
        const intruderToken = stubUser(intruderId, "Customer");

        stubs.stub(notificationModel, "markAsRead", async (id, userId) => {
            if (id !== 9 || userId !== ownerId) return null;
            return {
                id: 9,
                userId: ownerId,
                type: "ORDER_STATUS_UPDATED",
                category: "ORDER",
                title: "Đơn hàng đã hủy",
                body: "Nội dung",
                metadata: null,
                isRead: true,
                readAt: new Date("2026-12-18T05:00:00Z"),
                createdAt: new Date("2026-12-18T05:00:00Z")
            };
        });
        stubs.stub(notificationModel, "countUnreadByUserId", async () => 0);
        stubs.stub(notificationEventPublisher, "publishNotificationRead", () => true);
        stubs.stub(notificationEventPublisher, "publishNotificationCreated", () => true);

        const stolen = await request(app)
            .patch("/api/notifications/9/read")
            .set("Authorization", `Bearer ${intruderToken}`);
        assert.equal(stolen.status, 404);
        assert.equal(stolen.body.message, "Không tìm thấy thông báo.");

        const own = await request(app)
            .patch("/api/notifications/9/read")
            .set("Authorization", `Bearer ${ownerToken}`);
        assert.equal(own.status, 200);
        assert.equal(own.body.data.notification.id, 9);
        assert.equal(own.body.data.notification.userId, ownerId);
        assert.equal(own.body.data.notification.isRead, true);

        const invalid = await request(app)
            .patch("/api/notifications/not-a-number/read")
            .set("Authorization", `Bearer ${ownerToken}`);
        assert.equal(invalid.status, 400);
        assert.equal(invalid.body.message, "ID thông báo không hợp lệ.");

        const badPage = await request(app)
            .get("/api/notifications?limit=999")
            .set("Authorization", `Bearer ${ownerToken}`);
        assert.equal(badPage.status, 400);
    });
});
