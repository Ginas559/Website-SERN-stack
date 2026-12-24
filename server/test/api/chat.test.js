const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const chatService = require("../../src/services/chatService");
const chatApplicationService = require("../../src/services/chatApplicationService");
const stubs = createStubManager();

const pngSignature = Buffer.from([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52
]);
const pngFile = Buffer.concat([pngSignature, Buffer.alloc(24)]);
const pdfFile = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("not-an-image")]);
const oversizePngFile = Buffer.concat([pngSignature, Buffer.alloc(5 * 1024 * 1024)]);

afterEach(() => {
    stubs.restoreAll();
});

function token(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });
}

function stubUser(role, branchId = null) {
    stubs.stub(userModel, "findStatusById", async (id) => ({
        id,
        role,
        branch_id: branchId,
        isDelete: 0,
        isVerified: 1
    }));
}

describe("API: Chat REST endpoints", () => {
    it("requires authentication and denies Shipper access", async () => {
        assert.equal((await request(app).get("/api/chat/conversations")).status, 401);

        stubUser("Shipper");
        const shipperToken = token("shipper-1", "Shipper");
        const response = await request(app)
            .get("/api/chat/conversations")
            .set("Authorization", `Bearer ${shipperToken}`);
        assert.equal(response.status, 403);
    });

    it("allows only Customer to open a branch conversation and takes the customer ID from auth", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let received;
        stubs.stub(chatService, "openBranchConversation", async (...args) => {
            received = args;
            return { conversation: { id: 8 }, created: true };
        });

        const response = await request(app)
            .post("/api/chat/branches/4/conversations")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({ customerId: "forged-customer", branchId: 99 });

        assert.equal(response.status, 201);
        assert.deepEqual(received, ["customer-1", 4]);
        assert.equal(response.body.data.conversation.id, 8);

        stubUser("Employee");
        const employeeToken = token("employee-1", "Employee");
        const forbidden = await request(app)
            .post("/api/chat/branches/4/conversations")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(forbidden.status, 403);
    });

    it("validates direct-conversation target IDs and derives the initiator from auth", async () => {
        stubUser("Manager", 3);
        const managerToken = token("manager-1", "Manager");
        const targetUserId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        let received;
        stubs.stub(chatService, "openDirectConversation", async (...args) => {
            received = args;
            return { conversation: { id: 12 }, created: false };
        });

        const response = await request(app)
            .post("/api/chat/direct-conversations")
            .set("Authorization", `Bearer ${managerToken}`)
            .send({ targetUserId, userId: "forged-user" });
        assert.equal(response.status, 200);
        assert.deepEqual(received, ["manager-1", targetUserId]);

        const invalid = await request(app)
            .post("/api/chat/direct-conversations")
            .set("Authorization", `Bearer ${managerToken}`)
            .send({ targetUserId: "not-a-uuid" });
        assert.equal(invalid.status, 400);
    });

    it("validates message content and UUID idempotency before calling the service", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let calls = 0;
        stubs.stub(chatService, "sendMessage", async () => {
            calls += 1;
            return { message: { id: 1 }, created: true };
        });

        for (const { content, expectedMessage } of [
            { content: 42, expectedMessage: "Nội dung tin nhắn không hợp lệ." },
            { content: "", expectedMessage: "Nội dung tin nhắn không được để trống." },
            { content: " \t ", expectedMessage: "Nội dung tin nhắn không được để trống." },
            {
                content: ` ${"x".repeat(2001)} `,
                expectedMessage: "Tin nhắn không được vượt quá 2000 ký tự."
            }
        ]) {
            const invalidContent = await request(app)
                .post("/api/chat/conversations/8/messages")
                .set("Authorization", `Bearer ${customerToken}`)
                .send({ content, clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219" });
            assert.equal(invalidContent.status, 400);
            assert.ok(invalidContent.body.errors.some(({ field, message }) => (
                field === "content" && message === expectedMessage
            )));
        }

        const invalidId = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({ content: "Hello", clientMessageId: "bad-id" });
        assert.equal(invalidId.status, 400);
        assert.equal(calls, 0);
    });

    it("uses the authenticated sender for message creation and read state", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let sendArgs;
        let readArgs;
        stubs.stub(chatService, "sendMessage", async (...args) => {
            sendArgs = args;
            return { message: { id: 15 }, created: true };
        });
        stubs.stub(chatService, "markRead", async (...args) => {
            readArgs = args;
            return { conversationId: 8, lastReadAt: "2026-12-17T00:00:00.000Z" };
        });

        const message = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({
                content: "  Hello  ",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219",
                senderId: "forged-sender"
            });
        assert.equal(message.status, 201);
        assert.deepEqual(sendArgs, ["customer-1", 8, {
            content: "Hello",
            clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
        }]);

        const read = await request(app)
            .patch("/api/chat/conversations/8/read")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({ userId: "forged-user" });
        assert.equal(read.status, 200);
        assert.deepEqual(readArgs, ["customer-1", 8]);
    });

    it("passes only the authenticated user and validated pagination into chat services", async () => {
        stubUser("Employee", 7);
        const employeeToken = token("employee-1", "Employee");
        let listArgs;
        const conversationPage = {
            items: [{ id: 8, customerAvatar: null, peerAvatar: "/peer-avatar.png" }],
            page: 2,
            limit: 15,
            hasMore: false
        };
        stubs.stub(chatService, "listConversations", async (...args) => {
            listArgs = args;
            return conversationPage;
        });
        stubs.stub(chatService, "listMessages", async (...args) => {
            return { messages: [], nextBeforeId: null, hasMore: false, captured: args };
        });

        const list = await request(app)
            .get("/api/chat/conversations?page=2&limit=15")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(list.status, 200);
        assert.deepEqual(listArgs, ["employee-1", { page: 2, limit: 15 }]);
        assert.deepEqual(list.body.data, conversationPage);

        const messages = await request(app)
            .get("/api/chat/conversations/8/messages?beforeId=120&limit=10")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(messages.status, 200);
        assert.deepEqual(messages.body.data.captured, ["employee-1", 8, { beforeId: 120, limit: 10 }]);
    });

    it("allows Employees to look up branch Managers but denies other roles", async () => {
        stubUser("Employee", 7);
        const employeeToken = token("employee-1", "Employee");
        let receivedUserId;
        stubs.stub(chatService, "listBranchManagers", async (userId) => {
            receivedUserId = userId;
            return { items: [{ id: "manager-1", role: "Manager" }] };
        });

        const response = await request(app)
            .get("/api/chat/managers")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(response.status, 200);
        assert.equal(receivedUserId, "employee-1");

        stubUser("Manager", 7);
        const managerToken = token("manager-1", "Manager");
        const forbidden = await request(app)
            .get("/api/chat/managers")
            .set("Authorization", `Bearer ${managerToken}`);
        assert.equal(forbidden.status, 403);
    });

    it("allows Managers to look up Admin contacts but denies other roles", async () => {
        stubUser("Manager", 7);
        const managerToken = token("manager-1", "Manager");
        let receivedUserId;
        stubs.stub(chatService, "listChatAdmins", async (userId) => {
            receivedUserId = userId;
            return { items: [{ id: "admin-1", role: "Admin" }] };
        });

        const response = await request(app)
            .get("/api/chat/admins")
            .set("Authorization", `Bearer ${managerToken}`);
        assert.equal(response.status, 200);
        assert.equal(receivedUserId, "manager-1");

        stubUser("Employee", 7);
        const employeeToken = token("employee-1", "Employee");
        const forbidden = await request(app)
            .get("/api/chat/admins")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(forbidden.status, 403);
    });

    it("accepts a multipart image-only message and forwards the image buffer downstream", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let received;
        stubs.stub(chatApplicationService, "sendMessage", async (...args) => {
            received = args;
            return {
                message: { id: 41, content: "", imageUrl: "https://cdn.example/website/chat/8/a.png" },
                created: true
            };
        });

        const response = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .field("payload", JSON.stringify({
                content: "",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            }))
            .attach("imageFile", pngFile, { filename: "a.png", contentType: "image/png" });

        assert.equal(response.status, 201);
        assert.equal(response.body.data.created, true);
        assert.equal(response.body.data.message.imageUrl, "https://cdn.example/website/chat/8/a.png");
        assert.deepEqual(received[0], "customer-1");
        assert.equal(received[1], 8);
        assert.equal(received[2].content, "");
        assert.equal(received[2].clientMessageId, "c52aa39c-f168-48e1-a357-44049ea7c219");
        assert.ok(Buffer.isBuffer(received[2].imageBuffer));
        assert.ok(received[2].imageBuffer.equals(pngFile));
    });

    it("accepts a multipart image message that also carries trimmed text content", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let received;
        stubs.stub(chatApplicationService, "sendMessage", async (...args) => {
            received = args;
            return { message: { id: 42, content: "Xin chào", imageUrl: "https://cdn.example/b.png" }, created: true };
        });

        const response = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .field("payload", JSON.stringify({
                content: "  Xin chào  ",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            }))
            .attach("imageFile", pngFile, { filename: "b.png", contentType: "image/png" });

        assert.equal(response.status, 201);
        assert.equal(received[2].content, "Xin chào");
        assert.ok(Buffer.isBuffer(received[2].imageBuffer));
    });

    it("rejects a multipart upload whose file content is not the declared image type", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let calls = 0;
        stubs.stub(chatApplicationService, "sendMessage", async () => {
            calls += 1;
            return { message: { id: 1 }, created: true };
        });

        const response = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .field("payload", JSON.stringify({
                content: "",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            }))
            .attach("imageFile", pdfFile, { filename: "evil.png", contentType: "image/png" });

        assert.equal(response.status, 400);
        assert.equal(calls, 0);
    });

    it("rejects a multipart image larger than five megabytes with status 413", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let calls = 0;
        stubs.stub(chatApplicationService, "sendMessage", async () => {
            calls += 1;
            return { message: { id: 1 }, created: true };
        });

        const response = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .field("payload", JSON.stringify({
                content: "",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            }))
            .attach("imageFile", oversizePngFile, { filename: "big.png", contentType: "image/png" });

        assert.equal(response.status, 413);
        assert.equal(calls, 0);
    });

    it("still rejects empty JSON content without an attached image", async () => {
        stubUser("Customer");
        const customerToken = token("customer-1", "Customer");
        let calls = 0;
        stubs.stub(chatApplicationService, "sendMessage", async () => {
            calls += 1;
            return { message: { id: 1 }, created: true };
        });

        const response = await request(app)
            .post("/api/chat/conversations/8/messages")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({ content: "   ", clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219" });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.some(({ field }) => field === "content"));
        assert.equal(calls, 0);
    });
});
