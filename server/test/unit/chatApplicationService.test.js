const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const chatService = require("../../src/services/chatService");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const chatApplicationService = require("../../src/services/chatApplicationService");
const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Chat application service", () => {
    it("publishes a newly created message and returns the service result", async () => {
        const result = {
            created: true,
            message: { id: 21, conversationId: 7, content: "Hello" }
        };
        let serviceArgs;
        const published = [];
        stubs.stub(chatService, "sendMessage", async (...args) => {
            serviceArgs = args;
            return result;
        });
        stubs.stub(chatEventPublisher, "publishMessage", async (message) => {
            published.push(message);
            return true;
        });

        const actual = await chatApplicationService.sendMessage("user-1", 7, {
            content: "Hello",
            clientMessageId: "message-id"
        });

        assert.deepEqual(serviceArgs, ["user-1", 7, {
            content: "Hello",
            clientMessageId: "message-id"
        }]);
        assert.deepEqual(published, [result.message]);
        assert.equal(actual, result);
    });

    it("does not publish an idempotent message retry", async () => {
        const result = {
            created: false,
            message: { id: 21, conversationId: 7, content: "Hello" }
        };
        let publishCalls = 0;
        stubs.stub(chatService, "sendMessage", async () => result);
        stubs.stub(chatEventPublisher, "publishMessage", async () => {
            publishCalls += 1;
        });

        const actual = await chatApplicationService.sendMessage("user-1", 7, {
            content: "Hello",
            clientMessageId: "message-id"
        });

        assert.equal(publishCalls, 0);
        assert.equal(actual, result);
    });

    it("publishes the committed read receipt and returns the service result", async () => {
        const result = { conversationId: 7, lastReadAt: "2026-12-18T00:00:00.000Z" };
        let serviceArgs;
        const published = [];
        stubs.stub(chatService, "markRead", async (...args) => {
            serviceArgs = args;
            return result;
        });
        stubs.stub(chatEventPublisher, "publishReadUpdated", async (receipt) => {
            published.push(receipt);
            return true;
        });

        const actual = await chatApplicationService.markRead("user-1", 7);

        assert.deepEqual(serviceArgs, ["user-1", 7]);
        assert.deepEqual(published, [{
            conversationId: 7,
            lastReadAt: result.lastReadAt,
            readerId: "user-1"
        }]);
        assert.equal(actual, result);
    });

    it("preserves committed results when event publication rejects", async () => {
        const messageResult = {
            created: true,
            message: { id: 22, conversationId: 7, content: "Hello" }
        };
        const readResult = { conversationId: 7, lastReadAt: "2026-12-18T00:00:00.000Z" };
        const loggedErrors = [];
        stubs.stub(chatService, "sendMessage", async () => messageResult);
        stubs.stub(chatService, "markRead", async () => readResult);
        stubs.stub(chatEventPublisher, "publishMessage", async () => {
            throw new Error("message publisher unavailable");
        });
        stubs.stub(chatEventPublisher, "publishReadUpdated", async () => {
            throw new Error("read publisher unavailable");
        });
        stubs.stub(console, "error", (...args) => loggedErrors.push(args));

        assert.equal(
            await chatApplicationService.sendMessage("user-1", 7, {
                content: "Hello",
                clientMessageId: "message-id"
            }),
            messageResult
        );
        assert.equal(await chatApplicationService.markRead("user-1", 7), readResult);
        assert.equal(loggedErrors.length, 2);
    });
});
