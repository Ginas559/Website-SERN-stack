const { describe, it, afterEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const database = require("../../src/config/connectDB");

class FakeTransaction {
    constructor() {
        this.events = [];
    }

    async begin() {
        this.events.push("begin");
    }

    async commit() {
        this.events.push("commit");
    }

    async rollback() {
        this.events.push("rollback");
    }
}

const originalConnectDB = database.connectDB;
const originalTransaction = database.sql.Transaction;
database.connectDB = async () => ({});
database.sql.Transaction = FakeTransaction;
after(() => {
    database.connectDB = originalConnectDB;
    database.sql.Transaction = originalTransaction;
});

const chatModel = require("../../src/models/chatModel");
const chatService = require("../../src/services/chatService");
const chatApplicationService = require("../../src/services/chatApplicationService");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const notificationService = require("../../src/services/notificationService");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const CUSTOMER_ID = "11111111-1111-4111-8111-111111111111";
const EMPLOYEE_ID = "22222222-2222-4222-8222-222222222222";
const EMPLOYEE_ID_2 = "22222222-2222-4222-8222-222222222223";
const MANAGER_ID = "33333333-3333-4333-8333-333333333333";
const ADMIN_ID = "44444444-4444-4444-8444-444444444444";

describe("Unit: chat notification recipients", () => {
    it("sends customer branch messages to the branch employees only", async () => {
        const queries = [];
        stubs.stub(userModel, "findEmployeeIdsByBranch", async (branchId) => {
            queries.push(branchId);
            return [EMPLOYEE_ID, EMPLOYEE_ID_2, EMPLOYEE_ID, "  "];
        });

        const recipients = await chatService.getNotificationRecipientsForMessage(
            { id: CUSTOMER_ID, role: "Customer" },
            { conversationType: "CUSTOMER_BRANCH", branchId: 7, customerId: CUSTOMER_ID }
        );

        assert.deepEqual(recipients, [EMPLOYEE_ID, EMPLOYEE_ID_2]);
        assert.deepEqual(queries, [7]);
    });

    it("does not query the branch when the conversation has no branch snapshot", async () => {
        let calls = 0;
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => {
            calls += 1;
            return [EMPLOYEE_ID];
        });

        const recipients = await chatService.getNotificationRecipientsForMessage(
            { id: CUSTOMER_ID, role: "Customer" },
            { conversationType: "CUSTOMER_BRANCH", branchIsActive: 1, branchIsDeleted: 0 }
        );

        assert.deepEqual(recipients, []);
        assert.equal(calls, 0);
    });

    it("sends staff replies in a branch conversation back to the customer", async () => {
        let calls = 0;
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => {
            calls += 1;
            return [EMPLOYEE_ID_2];
        });

        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: EMPLOYEE_ID, role: "Employee" },
            { conversationType: "CUSTOMER_BRANCH", branchId: 7, customerId: CUSTOMER_ID }
        ), [CUSTOMER_ID]);

        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: MANAGER_ID, role: "Manager" },
            { conversationType: "CUSTOMER_BRANCH", branchId: 7, customerId: CUSTOMER_ID }
        ), [CUSTOMER_ID]);

        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: ADMIN_ID, role: "Admin" },
            { conversationType: "CUSTOMER_BRANCH", branchId: 7, customerId: CUSTOMER_ID }
        ), [CUSTOMER_ID]);

        assert.equal(calls, 0);
    });

    it("never notifies the Shipper role", async () => {
        let calls = 0;
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => {
            calls += 1;
            return [EMPLOYEE_ID];
        });

        const recipients = await chatService.getNotificationRecipientsForMessage(
            { id: "shipper-1", role: "Shipper" },
            { conversationType: "CUSTOMER_BRANCH", branchId: 7, customerId: CUSTOMER_ID }
        );

        assert.deepEqual(recipients, []);
        assert.equal(calls, 0);
    });

    it("resolves the opposite participant of a direct conversation", async () => {
        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: EMPLOYEE_ID, role: "Employee" },
            {
                conversationType: "EMPLOYEE_MANAGER",
                directUserOneId: EMPLOYEE_ID,
                directUserTwoId: MANAGER_ID
            }
        ), [MANAGER_ID]);

        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: MANAGER_ID, role: "Manager" },
            {
                conversationType: "EMPLOYEE_MANAGER",
                directUserOneId: EMPLOYEE_ID,
                directUserTwoId: MANAGER_ID
            }
        ), [EMPLOYEE_ID]);

        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: MANAGER_ID, role: "Manager" },
            {
                conversationType: "ADMIN_MANAGER",
                directUserOneId: ADMIN_ID,
                directUserTwoId: MANAGER_ID
            }
        ), [ADMIN_ID]);
    });

    it("returns nobody for unknown conversation types and missing actors", async () => {
        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: EMPLOYEE_ID, role: "Employee" },
            { conversationType: "CUSTOMER_BRANCH" }
        ), []);
        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: EMPLOYEE_ID, role: "Employee" },
            { conversationType: "ADMIN_MANAGER" }
        ), []);
        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(null, null), []);
        assert.deepEqual(await chatService.getNotificationRecipientsForMessage(
            { id: EMPLOYEE_ID, role: "Employee" },
            { conversationType: "SOMETHING_ELSE", customerId: CUSTOMER_ID, branchId: 7 }
        ), []);
    });
});

describe("Unit: chat notification sender name privacy", () => {
    function stubMessagePersistence(user, conversation, message) {
        stubs.stub(chatModel, "getUserContext", async () => user);
        stubs.stub(chatModel, "findAccessibleConversation", async () => conversation);
        stubs.stub(chatModel, "findMessageByClientId", async () => null);
        stubs.stub(chatModel, "createMessage", async (payload) => ({
            id: 41,
            conversationId: payload.conversationId,
            senderId: payload.senderId,
            content: payload.content,
            ...message
        }));
        stubs.stub(chatModel, "touchConversation", async () => true);
    }

    const employee = {
        id: EMPLOYEE_ID,
        role: "Employee",
        branchId: 7,
        fullName: "Nguyễn Nhân Viên",
        username: "staff-a",
        isDelete: 0,
        isVerified: 1,
        branchIsActive: 1,
        branchIsDeleted: 0
    };
    const customer = {
        id: CUSTOMER_ID,
        role: "Customer",
        branchId: null,
        fullName: "Trần Khách Hàng",
        username: "cust-a",
        isDelete: 0,
        isVerified: 1
    };
    const branchConversation = {
        id: 8,
        conversationType: "CUSTOMER_BRANCH",
        branchId: 7,
        customerId: CUSTOMER_ID,
        branchIsActive: 1,
        branchIsDeleted: 0
    };

    it("hides the staff name when the message goes to a Customer", async () => {
        stubMessagePersistence(employee, branchConversation, { senderName: "Nguyễn Nhân Viên" });

        const result = await chatService.sendMessage(EMPLOYEE_ID, 8, {
            content: "Đơn hàng của bạn đã được xác nhận",
            clientMessageId: "client-10"
        });

        assert.deepEqual(result.notificationRecipients, [CUSTOMER_ID]);
        assert.equal(result.notificationSenderName, null);
        assert.equal(result.message.senderName, "Nguyễn Nhân Viên");
    });

    it("keeps the customer name for staff recipients", async () => {
        stubs.stub(userModel, "findEmployeeIdsByBranch", async () => [EMPLOYEE_ID, EMPLOYEE_ID_2]);
        stubMessagePersistence(customer, branchConversation, { senderName: "Trần Khách Hàng" });

        const result = await chatService.sendMessage(CUSTOMER_ID, 8, {
            content: "Cho tôi hỏi về đơn hàng",
            clientMessageId: "client-11"
        });

        assert.deepEqual(result.notificationRecipients, [EMPLOYEE_ID, EMPLOYEE_ID_2]);
        assert.equal(result.notificationSenderName, "Trần Khách Hàng");
    });

    it("keeps internal staff names in direct conversations", async () => {
        stubMessagePersistence(employee, {
            id: 9,
            conversationType: "EMPLOYEE_MANAGER",
            directUserOneId: EMPLOYEE_ID,
            directUserTwoId: MANAGER_ID
        }, { senderName: "Nguyễn Nhân Viên" });

        const result = await chatService.sendMessage(EMPLOYEE_ID, 9, {
            content: "Báo cáo ca sáng",
            clientMessageId: "client-12"
        });

        assert.deepEqual(result.notificationRecipients, [MANAGER_ID]);
        assert.equal(result.notificationSenderName, "Nguyễn Nhân Viên");
    });

    it("does not leak the hidden name through the notification title", async () => {
        stubMessagePersistence(employee, branchConversation, { senderName: "Nguyễn Nhân Viên" });
        let notified;
        stubs.stub(notificationService, "notifyChatMessageSafe", async (payload) => {
            notified = payload;
            return { created: true, notification: { id: 6 } };
        });

        await chatApplicationService.sendMessage(EMPLOYEE_ID, 8, {
            content: "Đơn hàng của bạn đã được xác nhận",
            clientMessageId: "client-13"
        });

        assert.equal(notified.senderName, null);
        assert.deepEqual(notified.recipientIds, [CUSTOMER_ID]);
    });
});

describe("Unit: chat message notification fan-out", () => {
    it("notifies resolved recipients without changing the service result", async () => {
        const result = {
            created: true,
            message: { id: 31, conversationId: 8, senderId: CUSTOMER_ID, senderName: "Khách A", content: "Xin chào" },
            notificationRecipients: [EMPLOYEE_ID, MANAGER_ID],
            notificationSenderName: "Khách A"
        };
        const published = [];
        const notified = [];
        stubs.stub(chatService, "sendMessage", async () => result);
        stubs.stub(chatEventPublisher, "publishMessage", async (message) => {
            published.push(message);
            return true;
        });
        stubs.stub(notificationService, "notifyChatMessageSafe", async (payload) => {
            notified.push(payload);
            return { created: true, notification: { id: 1 } };
        });

        const actual = await chatApplicationService.sendMessage(CUSTOMER_ID, 8, {
            content: "Xin chào",
            clientMessageId: "client-1"
        });

        assert.equal(actual, result);
        assert.equal(Object.prototype.hasOwnProperty.call(actual, "notificationRecipients"), false);
        assert.equal(Object.prototype.hasOwnProperty.call(actual, "notificationSenderName"), false);
        assert.deepEqual(published, [result.message]);
        assert.equal(notified.length, 1);
        assert.deepEqual(notified[0].recipientIds, [EMPLOYEE_ID, MANAGER_ID]);
        assert.equal(notified[0].message, result.message);
        assert.equal(notified[0].senderName, "Khách A");
    });

    it("skips the fan-out when there is no valid recipient", async () => {
        let notifyCalls = 0;
        stubs.stub(chatService, "sendMessage", async () => ({
            created: true,
            message: { id: 32, conversationId: 8, content: "Xin chào" },
            notificationRecipients: []
        }));
        stubs.stub(chatEventPublisher, "publishMessage", async () => true);
        stubs.stub(notificationService, "notifyChatMessageSafe", async () => {
            notifyCalls += 1;
            return { created: false, notification: null };
        });

        await chatApplicationService.sendMessage(CUSTOMER_ID, 8, {
            content: "Xin chào",
            clientMessageId: "client-2"
        });

        assert.equal(notifyCalls, 0);
    });

    it("keeps the committed message result when the fan-out rejects", async () => {
        const logged = [];
        stubs.stub(chatService, "sendMessage", async () => ({
            created: true,
            message: { id: 33, conversationId: 8, content: "Xin chào" },
            notificationRecipients: [EMPLOYEE_ID]
        }));
        stubs.stub(chatEventPublisher, "publishMessage", async () => true);
        stubs.stub(notificationService, "notifyChatMessageSafe", async () => {
            throw new Error("notification database unavailable");
        });
        stubs.stub(console, "error", (...args) => logged.push(args));

        const actual = await chatApplicationService.sendMessage(CUSTOMER_ID, 8, {
            content: "Xin chào",
            clientMessageId: "client-3"
        });

        assert.equal(actual.message.id, 33);
        assert.equal(actual.created, true);
        assert.equal(logged.length, 1);
    });
});
