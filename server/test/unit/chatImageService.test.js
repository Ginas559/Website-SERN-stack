const { test, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../../src/config/connectDB");

const originalConnectDB = database.connectDB;
const originalTransaction = database.sql.Transaction;
const transactions = [];

class FakeTransaction {
    constructor() {
        this.events = [];
        transactions.push(this);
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

database.connectDB = async () => ({});
database.sql.Transaction = FakeTransaction;

const chatModel = require("../../src/models/chatModel");
const chatService = require("../../src/services/chatService");
const chatApplicationService = require("../../src/services/chatApplicationService");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const cloudinaryService = require("../../src/services/cloudinaryService");
const notificationService = require("../../src/services/notificationService");
const userModel = require("../../src/models/userModel");
const {
    validateChatMessageContent,
    normalizeChatMessageContent
} = require("../../src/utils/chatMessageContent");

const originals = new Map();

function stub(target, methodName, replacement) {
    const key = `${target === chatModel ? "chatModel" : target === cloudinaryService
        ? "cloudinaryService" : target === chatService
            ? "chatService" : target === chatEventPublisher
                ? "chatEventPublisher" : "other"}:${methodName}`;
    if (!originals.has(key)) originals.set(key, { target, methodName, original: target[methodName] });
    target[methodName] = replacement;
}

function restoreStubs() {
    for (const { target, methodName, original } of originals.values()) {
        target[methodName] = original;
    }
    originals.clear();
    transactions.length = 0;
}

afterEach(restoreStubs);

const messageId = "e8f62e61-5fd5-49f4-a4bd-9b7508de2ee3";
const imageBuffer = Buffer.from("fake-png-bytes");
const imageUrl = "https://cdn.example/website/chat/4/stored.png";
const activeBranchConversation = {
    id: 4,
    conversationType: "CUSTOMER_BRANCH",
    branchIsActive: 1,
    branchIsDeleted: 0
};

function customer() {
    return {
        id: "customer-1",
        role: "Customer",
        username: "customer.one",
        fullName: "Customer One",
        branchId: null,
        branchIsDeleted: null,
        branchIsActive: null,
        isDelete: 0,
        isVerified: 1
    };
}

function stubAuthorizedCustomer(conversation = activeBranchConversation) {
    stub(chatModel, "getUserContext", async () => customer());
    stub(chatModel, "findAccessibleConversation", async () => conversation);
}

function stubUploadRecorder(result = { calls: [] }) {
    stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => {
        result.calls.push({ buffer, folder });
        return persist(imageUrl);
    });
    return result;
}

test("validateChatMessageContent allows empty payloads only when allowEmpty is set", () => {
    for (const content of ["", null, undefined]) {
        assert.deepEqual(validateChatMessageContent(content, { allowEmpty: true }), {
            normalizedContent: "",
            error: null
        });
    }
    assert.deepEqual(validateChatMessageContent(" \t ", { allowEmpty: true }), {
        normalizedContent: "",
        error: null
    });

    assert.equal(validateChatMessageContent("").error, "empty");
    assert.equal(validateChatMessageContent(" \t ").error, "empty");
    assert.equal(validateChatMessageContent(null).error, "invalid_type");
    assert.equal(validateChatMessageContent(undefined).error, "invalid_type");
    assert.equal(validateChatMessageContent(null, { allowEmpty: false }).error, "invalid_type");
});

test("validateChatMessageContent keeps rejecting non-strings and overlong text with allowEmpty", () => {
    assert.equal(validateChatMessageContent(42, { allowEmpty: true }).error, "invalid_type");
    assert.equal(validateChatMessageContent({}, { allowEmpty: true }).error, "invalid_type");
    assert.equal(validateChatMessageContent("x".repeat(2001), { allowEmpty: true }).error, "too_long");
    assert.equal(validateChatMessageContent("x".repeat(2000), { allowEmpty: true }).error, null);
});

test("normalizeChatMessageContent forwards the allowEmpty option", () => {
    assert.equal(normalizeChatMessageContent(null, { allowEmpty: true }), "");
    assert.equal(normalizeChatMessageContent("  Xin chào  ", { allowEmpty: true }), "Xin chào");
    assert.equal(normalizeChatMessageContent(undefined), undefined);
});

test("image-only message uploads to the chat folder and stores the image url", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => null);
    const uploads = stubUploadRecorder();
    let createArgs;
    stub(chatModel, "createMessage", async (args) => {
        createArgs = args;
        return { id: 41, conversationId: 4, content: args.content, imageUrl: args.imageUrl };
    });
    stub(chatModel, "touchConversation", async () => {});

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "",
        clientMessageId: messageId,
        imageBuffer
    });

    assert.equal(uploads.calls.length, 1);
    assert.equal(uploads.calls[0].buffer, imageBuffer);
    assert.equal(uploads.calls[0].folder, "website/chat/4");
    assert.equal(createArgs.content, "");
    assert.equal(createArgs.imageUrl, imageUrl);
    assert.equal(result.created, true);
    assert.equal(result.message.content, "");
    assert.equal(result.message.imageUrl, imageUrl);
    assert.deepEqual(transactions.map((transaction) => transaction.events.at(-1)), ["commit", "commit"]);
});

test("image plus text message stores the trimmed content together with the image url", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => null);
    const uploads = stubUploadRecorder();
    let createArgs;
    stub(chatModel, "createMessage", async (args) => {
        createArgs = args;
        return { id: 42, content: args.content, imageUrl: args.imageUrl };
    });
    stub(chatModel, "touchConversation", async () => {});

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "  Xin chào  ",
        clientMessageId: messageId,
        imageBuffer
    });

    assert.equal(uploads.calls.length, 1);
    assert.equal(createArgs.content, "Xin chào");
    assert.equal(createArgs.imageUrl, imageUrl);
    assert.equal(result.message.content, "Xin chào");
    assert.equal(result.message.imageUrl, imageUrl);
});

test("image send to an inaccessible conversation fails before any Cloudinary upload", async () => {
    stub(chatModel, "getUserContext", async () => customer());
    stub(chatModel, "findAccessibleConversation", async () => null);
    const uploads = stubUploadRecorder();
    let createCalls = 0;
    stub(chatModel, "createMessage", async () => {
        createCalls += 1;
    });

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "",
            clientMessageId: messageId,
            imageBuffer
        }),
        (error) => error.statusCode === 404
    );
    assert.equal(uploads.calls.length, 0);
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("image send to an inactive branch is rejected before any Cloudinary upload", async () => {
    stubAuthorizedCustomer({ ...activeBranchConversation, branchIsActive: 0 });
    stub(chatModel, "findMessageByClientId", async () => null);
    const uploads = stubUploadRecorder();
    let createCalls = 0;
    stub(chatModel, "createMessage", async () => {
        createCalls += 1;
    });

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "Đi đâu chi nhánh tắt rồi",
            clientMessageId: messageId,
            imageBuffer
        }),
        (error) => error.statusCode === 409 && error.code === "CHAT_BRANCH_INACTIVE"
    );
    assert.equal(uploads.calls.length, 0);
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("image retry with identical content reuses the saved message without uploading again", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => ({
        id: 41,
        content: "",
        imageUrl,
        clientMessageId: messageId
    }));
    const uploads = stubUploadRecorder();
    let createCalls = 0;
    stub(chatModel, "createMessage", async () => {
        createCalls += 1;
    });

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "",
        clientMessageId: messageId,
        imageBuffer
    });

    assert.equal(result.created, false);
    assert.equal(result.message.id, 41);
    assert.equal(result.message.imageUrl, imageUrl);
    assert.equal(uploads.calls.length, 0);
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "commit");
});

test("image retry against a text-only stored message conflicts without uploading", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => ({
        id: 41,
        content: "Same text",
        imageUrl: null,
        clientMessageId: messageId
    }));
    const uploads = stubUploadRecorder();

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "Same text",
            clientMessageId: messageId,
            imageBuffer
        }),
        (error) => error.statusCode === 409 && error.code === "CHAT_IDEMPOTENCY_CONFLICT"
    );
    assert.equal(uploads.calls.length, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("text retry against a stored image message conflicts before any transaction", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => ({
        id: 41,
        content: "Same text",
        imageUrl,
        clientMessageId: messageId
    }));

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "Same text",
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 409 && error.code === "CHAT_IDEMPOTENCY_CONFLICT"
    );
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("text-only send never reaches the Cloudinary service and keeps the original flow", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => null);
    const uploads = stubUploadRecorder();
    let createArgs;
    stub(chatModel, "createMessage", async (args) => {
        createArgs = args;
        return { id: 43, content: args.content, imageUrl: args.imageUrl };
    });
    stub(chatModel, "touchConversation", async () => {});

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "Hello",
        clientMessageId: messageId
    });

    assert.equal(uploads.calls.length, 0);
    assert.equal(createArgs.imageUrl, null);
    assert.equal(result.created, true);
    assert.equal(transactions.length, 1);
});

test("empty content without an image is still rejected before opening a transaction", async () => {
    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "   ",
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 400
    );
    assert.equal(transactions.length, 0);
});

test("chatApplicationService publishes the stored image url for a newly created image message", async () => {
    stubAuthorizedCustomer();
    stub(chatModel, "findMessageByClientId", async () => null);
    const uploads = stubUploadRecorder();
    stub(chatModel, "createMessage", async (args) => ({
        id: 44,
        conversationId: 4,
        content: args.content,
        imageUrl: args.imageUrl
    }));
    stub(chatModel, "touchConversation", async () => {});
    const published = [];
    stub(chatEventPublisher, "publishMessage", async (message) => {
        published.push(message);
        return true;
    });

    const result = await chatApplicationService.sendMessage("customer-1", 4, {
        content: "Nhìn này",
        clientMessageId: messageId,
        imageBuffer
    });

    assert.equal(result.created, true);
    assert.equal(uploads.calls.length, 1);
    assert.equal(published.length, 1);
    assert.equal(published[0].id, 44);
    assert.equal(published[0].content, "Nhìn này");
    assert.equal(published[0].imageUrl, imageUrl);
});

test("chatApplicationService fans out a notification after a persisted image-only message", async () => {
    const recipientId = "22222222-2222-4222-8222-222222222222";
    stubAuthorizedCustomer({
        ...activeBranchConversation,
        branchId: 7,
        customerId: "customer-1"
    });
    stub(chatModel, "findMessageByClientId", async () => null);
    stub(userModel, "findEmployeeIdsByBranch", async () => [recipientId]);
    stubUploadRecorder();
    stub(chatModel, "createMessage", async (args) => ({
        id: 45,
        conversationId: 4,
        senderId: args.senderId,
        content: args.content,
        imageUrl: args.imageUrl
    }));
    stub(chatModel, "touchConversation", async () => {});
    stub(chatEventPublisher, "publishMessage", async () => true);
    let notificationPayload;
    stub(notificationService, "notifyChatMessageSafe", async (payload) => {
        notificationPayload = payload;
        return { created: true, notification: { id: 9 } };
    });

    const result = await chatApplicationService.sendMessage("customer-1", 4, {
        content: "",
        clientMessageId: messageId,
        imageBuffer
    });

    assert.equal(result.created, true);
    assert.equal(result.message.imageUrl, imageUrl);
    assert.deepEqual(notificationPayload.recipientIds, [recipientId]);
    assert.equal(notificationPayload.message.id, 45);
    assert.equal(notificationPayload.message.imageUrl, imageUrl);
});

after(() => {
    database.connectDB = originalConnectDB;
    database.sql.Transaction = originalTransaction;
});
