const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const notificationService = require("../../src/services/notificationService");
const notificationModel = require("../../src/models/notificationModel");
const notificationEventPublisher = require("../../src/realtime/notificationEventPublisher");
const {
    NOTIFICATION_TYPES,
    NOTIFICATION_CATEGORIES
} = require("../../src/constants/notificationConstants");
const { NOTIFICATION_EVENTS } = require("../../src/realtime/notificationEventContract");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const CUSTOMER_ID = "11111111-1111-4111-8111-111111111111";
const EMPLOYEE_ID = "22222222-2222-4222-8222-222222222222";
const MANAGER_ID = "33333333-3333-4333-8333-333333333333";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";

function notificationRow(overrides = {}) {
    return {
        id: 1,
        userId: CUSTOMER_ID,
        type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
        category: NOTIFICATION_CATEGORIES.ORDER,
        title: "Tiêu đề",
        body: "Nội dung",
        metadata: null,
        isRead: false,
        readAt: null,
        createdAt: new Date("2026-12-18T02:00:00Z"),
        ...overrides
    };
}

function stubCreateSuccess(row = notificationRow()) {
    const calls = [];
    stubs.stub(notificationModel, "createNotification", async (payload) => {
        calls.push(payload);
        return { created: true, notification: row };
    });
    return calls;
}

function stubUnreadCount(value = 4) {
    stubs.stub(notificationModel, "countUnreadByUserId", async () => value);
}

function stubPublisher() {
    const events = [];
    stubs.stub(notificationEventPublisher, "publishNotificationCreated", (...args) => {
        events.push(["created", args]);
        return true;
    });
    stubs.stub(notificationEventPublisher, "publishNotificationRead", (...args) => {
        events.push(["read", args]);
        return true;
    });
    stubs.stub(notificationEventPublisher, "publishNotificationsReadAll", (...args) => {
        events.push(["read-all", args]);
        return true;
    });
    return events;
}

describe("Unit: notifySafe", () => {
    it("persists a valid notification and publishes the realtime event", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(7);
        const events = stubPublisher();

        const result = await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: "  Đơn hàng đã hủy  ",
            body: "  Nội dung thông báo  ",
            metadata: { orderId: ORDER_ID },
            dedupeKey: "order-status:1:Cancelled"
        });

        assert.equal(result.created, true);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].title, "Đơn hàng đã hủy");
        assert.equal(calls[0].body, "Nội dung thông báo");
        assert.equal(events.length, 1);
        assert.equal(events[0][0], "created");
        assert.equal(events[0][1][0], CUSTOMER_ID);
        assert.equal(events[0][1][1], result.notification);
        assert.equal(events[0][1][2], 7);
    });

    it("skips invalid type, category and empty payloads without touching the model", async () => {
        let modelCalls = 0;
        stubs.stub(notificationModel, "createNotification", async () => {
            modelCalls += 1;
            return { created: true, notification: notificationRow() };
        });
        stubPublisher();

        const base = {
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: "Tiêu đề",
            body: "Nội dung"
        };
        const invalid = [
            { ...base, userId: null },
            { ...base, title: "   " },
            { ...base, body: "" },
            { ...base, type: "UNKNOWN_TYPE" },
            { ...base, category: "UNKNOWN_CATEGORY" }
        ];
        for (const payload of invalid) {
            const result = await notificationService.notifySafe(payload);
            assert.equal(result.created, false);
            assert.equal(result.notification, null);
        }
        assert.equal(modelCalls, 0);
    });

    it("does not publish when the dedupe key already exists", async () => {
        stubs.stub(notificationModel, "createNotification", async () => ({
            created: false,
            notification: null
        }));
        let unreadCalls = 0;
        stubs.stub(notificationModel, "countUnreadByUserId", async () => {
            unreadCalls += 1;
            return 1;
        });
        const events = stubPublisher();

        const result = await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.CHAT_MESSAGE,
            category: NOTIFICATION_CATEGORIES.CHAT,
            title: "Tin nhắn",
            body: "Nội dung",
            dedupeKey: "chat-msg:9"
        });

        assert.deepEqual(result, { created: false, notification: null });
        assert.equal(unreadCalls, 0);
        assert.deepEqual(events, []);
    });

    it("fails safe when the model rejects", async () => {
        const logged = [];
        stubs.stub(console, "error", (...args) => logged.push(args));
        stubs.stub(notificationModel, "createNotification", async () => {
            throw new Error("database unavailable");
        });

        const result = await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: "Tiêu đề",
            body: "Nội dung"
        });

        assert.deepEqual(result, { created: false, notification: null });
        assert.equal(logged.length, 1);
    });

    it("fails safe when realtime publication rejects", async () => {
        stubCreateSuccess();
        stubUnreadCount(1);
        const logged = [];
        stubs.stub(console, "error", (...args) => logged.push(args));
        stubs.stub(notificationEventPublisher, "publishNotificationCreated", () => {
            throw new Error("socket server unavailable");
        });

        const result = await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: "Tiêu đề",
            body: "Nội dung"
        });

        assert.equal(result.created, true);
        assert.equal(logged.length, 1);
    });

    it("truncates the title and body to the storage limits", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(0);
        stubPublisher();

        await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.CHAT_MESSAGE,
            category: NOTIFICATION_CATEGORIES.CHAT,
            title: "A".repeat(260),
            body: "B".repeat(700)
        });

        assert.equal(calls[0].title.length, 200);
        assert.equal(calls[0].body.length, 500);
    });
    it("keeps the created notification when the unread count query fails", async () => {
        stubCreateSuccess();
        const logged = [];
        stubs.stub(console, "error", (...args) => logged.push(args));
        stubs.stub(notificationModel, "countUnreadByUserId", async () => {
            throw new Error("unread count query failed");
        });

        const result = await notificationService.notifySafe({
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: "Tiêu đề",
            body: "Nội dung"
        });

        assert.equal(result.created, true);
        assert.ok(result.notification);
        assert.equal(logged.length, 1);
    });
});

describe("Unit: notifyOrderStatusChangeSafe", () => {
    it("builds the Vietnamese order status notification from a numeric status", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(2);
        stubPublisher();

        const result = await notificationService.notifyOrderStatusChangeSafe({
            userId: CUSTOMER_ID,
            orderId: ORDER_ID,
            status: 4
        });

        assert.equal(result.created, true);
        assert.deepEqual(calls[0], {
            userId: CUSTOMER_ID,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: `Đơn hàng #${ORDER_ID} Đã hủy`,
            body: `Đơn hàng #${ORDER_ID} của bạn đã chuyển sang trạng thái Đã hủy.`,
            metadata: { orderId: ORDER_ID, status: "Cancelled", route: { tab: "orders" } },
            dedupeKey: `order-status:${ORDER_ID}:Cancelled`
        });
    });

    it("maps every supported status label and keeps unknown values", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(0);
        stubPublisher();

        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: 0 });
        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: 1 });
        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: 2 });
        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: "Delivered" });
        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: 3 });
        await notificationService.notifyOrderStatusChangeSafe({ userId: CUSTOMER_ID, orderId: 10, status: "OnHold" });

        assert.deepEqual(calls.map((call) => call.title), [
            "Đơn hàng #10 Chờ xử lý",
            "Đơn hàng #10 Đã xác nhận",
            "Đơn hàng #10 Đang giao hàng",
            "Đơn hàng #10 Đã giao hàng",
            "Đơn hàng #10 Hoàn thành",
            "Đơn hàng #10 OnHold"
        ]);
        assert.deepEqual(calls.map((call) => call.dedupeKey), [
            "order-status:10:Pending",
            "order-status:10:Confirmed",
            "order-status:10:Shipping",
            "order-status:10:Delivered",
            "order-status:10:Completed",
            "order-status:10:OnHold"
        ]);
    });

    it("skips the database when the recipient or payload is unusable", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(0);
        stubPublisher();

        const cases = [
            { userId: "user-1", orderId: ORDER_ID, status: 4 },
            { userId: null, orderId: ORDER_ID, status: 4 },
            { userId: CUSTOMER_ID, orderId: null, status: 4 },
            { userId: CUSTOMER_ID, orderId: ORDER_ID, status: null }
        ];
        for (const payload of cases) {
            const result = await notificationService.notifyOrderStatusChangeSafe(payload);
            assert.deepEqual(result, { created: false, notification: null });
        }
        assert.equal(calls.length, 0);
    });
});

describe("Unit: notifyChatMessageSafe", () => {
    it("notifies unique recipients, excludes the sender and previews long messages", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(1);
        stubPublisher();

        const longContent = "X".repeat(140);
        const result = await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID, EMPLOYEE_ID, CUSTOMER_ID, "  ", MANAGER_ID],
            senderName: "Nguyễn Văn A",
            message: {
                id: 55,
                conversationId: 8,
                senderId: CUSTOMER_ID,
                content: longContent
            }
        });

        assert.equal(result.created, true);
        assert.deepEqual(calls.map((call) => call.userId), [EMPLOYEE_ID, MANAGER_ID]);
        assert.deepEqual(calls.map((call) => call.category), [
            NOTIFICATION_CATEGORIES.CHAT,
            NOTIFICATION_CATEGORIES.CHAT
        ]);
        assert.deepEqual(calls.map((call) => call.type), [
            NOTIFICATION_TYPES.CHAT_MESSAGE,
            NOTIFICATION_TYPES.CHAT_MESSAGE
        ]);
        assert.equal(calls[0].title, "Tin nhắn mới từ Nguyễn Văn A");
        assert.equal(calls[0].body, `${"X".repeat(120)}...`);
        assert.deepEqual(calls[0].metadata, {
            conversationId: 8,
            messageId: 55,
            route: { tab: "chat" }
        });
        assert.deepEqual(calls.map((call) => call.dedupeKey), ["chat-msg:55", "chat-msg:55"]);
    });

    it("falls back to the generic title when the sender name is missing", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(0);
        stubPublisher();

        await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID],
            message: { id: 56, conversationId: 8, senderId: CUSTOMER_ID, content: " ngắn " }
        });

        assert.equal(calls[0].title, "Bạn có tin nhắn mới");
        assert.equal(calls[0].body, "ngắn");
    });

    it("creates and publishes an image-only chat notification", async () => {
        const calls = stubCreateSuccess();
        stubUnreadCount(2);
        const events = stubPublisher();

        const result = await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID],
            senderName: "Nguyễn Văn A",
            message: {
                id: 60,
                conversationId: 8,
                senderId: CUSTOMER_ID,
                content: "",
                imageUrl: "https://cdn.example/website/chat/8/photo.png"
            }
        });

        assert.equal(result.created, true);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].body, "Đã gửi một hình ảnh");
        assert.deepEqual(calls[0].metadata, {
            conversationId: 8,
            messageId: 60,
            route: { tab: "chat" }
        });
        assert.equal(Object.prototype.hasOwnProperty.call(calls[0].metadata, "imageUrl"), false);
        assert.equal(calls[0].dedupeKey, "chat-msg:60");
        assert.equal(events.length, 1);
    });

    it("does nothing without recipients, message or preview", async () => {
        const calls = stubCreateSuccess();
        stubPublisher();

        assert.deepEqual(await notificationService.notifyChatMessageSafe({
            recipientIds: [CUSTOMER_ID],
            message: { id: 57, conversationId: 8, senderId: CUSTOMER_ID, content: "Hello" }
        }), { created: false, notification: null });

        assert.deepEqual(await notificationService.notifyChatMessageSafe({
            recipientIds: [],
            message: { id: 57, conversationId: 8, senderId: CUSTOMER_ID, content: "Hello" }
        }), { created: false, notification: null });

        assert.deepEqual(await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID],
            message: null
        }), { created: false, notification: null });

        assert.deepEqual(await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID],
            message: { id: 58, conversationId: 8, senderId: CUSTOMER_ID, content: "   " }
        }), { created: false, notification: null });

        assert.equal(calls.length, 0);
    });

    it("fails safe when the model rejects", async () => {
        const logged = [];
        stubs.stub(console, "error", (...args) => logged.push(args));
        stubs.stub(notificationModel, "createNotification", async () => {
            throw new Error("database unavailable");
        });

        const result = await notificationService.notifyChatMessageSafe({
            recipientIds: [EMPLOYEE_ID, MANAGER_ID],
            message: { id: 59, conversationId: 8, senderId: CUSTOMER_ID, content: "Hello" }
        });

        assert.equal(result.created, false);
        assert.equal(result.notification, null);
        assert.equal(result.results.length, 2);
        assert.equal(logged.length, 2);
    });
});

describe("Unit: notification query and read commands", () => {
    it("lists notifications with pagination metadata", async () => {
        let pagination;
        stubs.stub(notificationModel, "findByUserId", async (_userId, options) => {
            pagination = options;
            return { notifications: [notificationRow({ id: 2 })], total: 12 };
        });
        stubUnreadCount(3);

        const result = await notificationService.getMyNotifications(CUSTOMER_ID, { page: "2", limit: "5" });

        assert.deepEqual(pagination, { page: 2, limit: 5 });
        assert.equal(result.total, 12);
        assert.equal(result.unreadCount, 3);
        assert.equal(result.totalPages, 3);
        assert.equal(result.notifications.length, 1);
    });

    it("rejects an invalid page or limit", async () => {
        stubs.stub(notificationModel, "findByUserId", async () => {
            throw new Error("must not query with invalid pagination");
        });

        const cases = [{ page: "abc" }, { page: "0" }, { page: 1001 }, { limit: "-1" }, { limit: 51 }, { limit: "2.5" }];
        for (const query of cases) {
            await assert.rejects(
                () => notificationService.getMyNotifications(CUSTOMER_ID, query),
                (error) => error.statusCode === 400
            );
        }
    });

    it("counts unread notifications for the authenticated user", async () => {
        stubUnreadCount(0);
        assert.deepEqual(await notificationService.getUnreadCount(CUSTOMER_ID), { unreadCount: 0 });
    });

    it("validates the notification id and reports a missing notification as 404", async () => {
        const events = stubPublisher();
        stubUnreadCount(1);
        let queriedId = null;
        stubs.stub(notificationModel, "markAsRead", async (id) => {
            queriedId = id;
            return null;
        });

        for (const badId of ["abc", "0", "-3", "99.5", "", null, undefined]) {
            await assert.rejects(
                () => notificationService.markAsRead(CUSTOMER_ID, badId),
                (error) => error.statusCode === 400 && error.message === "ID thông báo không hợp lệ."
            );
        }

        await assert.rejects(
            () => notificationService.markAsRead(CUSTOMER_ID, "7"),
            (error) => error.statusCode === 404 && error.message === "Không tìm thấy thông báo."
        );
        assert.equal(queriedId, 7);
        assert.deepEqual(events, []);
    });

    it("publishes notification:read after a successful mark", async () => {        const events = stubPublisher();
        stubUnreadCount(2);
        const readAt = new Date("2026-12-18T03:00:00Z");
        stubs.stub(notificationModel, "markAsRead", async () => notificationRow({ id: 7, isRead: true, readAt }));

        const result = await notificationService.markAsRead(CUSTOMER_ID, 7);

        assert.equal(result.notification.id, 7);
        assert.equal(result.unreadCount, 2);
        assert.equal(events.length, 1);
        assert.equal(events[0][0], "read");
        assert.deepEqual(events[0][1], [CUSTOMER_ID, {
            notificationId: 7,
            readAt,
            unreadCount: 2
        }]);
        assert.equal(NOTIFICATION_EVENTS.READ, "notification:read");
    });

    it("skips the realtime event when no notification was unread", async () => {
        const events = stubPublisher();
        stubs.stub(notificationModel, "markAllAsRead", async () => ({ updatedCount: 0, readAt: null }));

        const result = await notificationService.markAllAsRead(CUSTOMER_ID);

        assert.deepEqual(result, { updatedCount: 0, unreadCount: 0, readAt: null });
        assert.deepEqual(events, []);
    });

    it("publishes notification:read-all when notifications were marked read", async () => {
        const events = stubPublisher();
        const readAt = new Date("2026-12-18T04:00:00Z");
        stubs.stub(notificationModel, "markAllAsRead", async () => ({ updatedCount: 3, readAt }));

        const result = await notificationService.markAllAsRead(CUSTOMER_ID);

        assert.deepEqual(result, { updatedCount: 3, unreadCount: 0, readAt });
        assert.deepEqual(events, [["read-all", [CUSTOMER_ID, { readAt }]]]);
        assert.equal(NOTIFICATION_EVENTS.READ_ALL, "notification:read-all");
    });
});
