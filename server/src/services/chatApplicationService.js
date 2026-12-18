const chatService = require("./chatService");
const chatEventPublisher = require("../realtime/chatEventPublisher");

async function publishAfterCommit(publish) {
    try {
        await publish();
    } catch (error) {
        console.error("Chat event publication failed after the database commit:", error);
    }
}

async function sendMessage(userId, conversationId, message) {
    const result = await chatService.sendMessage(userId, conversationId, message);
    if (result.created) {
        await publishAfterCommit(() => chatEventPublisher.publishMessage(result.message));
    }
    return result;
}

async function markRead(userId, conversationId) {
    const result = await chatService.markRead(userId, conversationId);
    await publishAfterCommit(() => chatEventPublisher.publishReadUpdated({
        ...result,
        readerId: userId
    }));
    return result;
}

module.exports = { sendMessage, markRead };
