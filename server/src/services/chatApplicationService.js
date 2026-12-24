const chatService = require("./chatService");
const chatEventPublisher = require("../realtime/chatEventPublisher");
const notificationService = require("./notificationService");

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
        const recipientIds = Array.isArray(result.notificationRecipients)
            ? result.notificationRecipients
            : [];
        await publishAfterCommit(() => chatEventPublisher.publishMessage(result.message, recipientIds));
        if (recipientIds.length > 0) {
            await publishAfterCommit(() => notificationService.notifyChatMessageSafe({
                recipientIds,
                message: result.message,
                senderName: result.notificationSenderName ?? null
            }));
        }
    }
    delete result.notificationRecipients;
    delete result.notificationSenderName;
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
