const { validateChatMessageContent } = require("../utils/chatMessageContent");

const CHAT_EVENTS = Object.freeze({
    JOIN: "chat:join",
    LEAVE: "chat:leave",
    SEND_MESSAGE: "chat:send-message",
    MESSAGE: "chat:message",
    MARK_READ: "chat:mark-read",
    READ_UPDATED: "chat:read-updated",
    ERROR: "chat:error"
});

const CHAT_ERROR_CODES = Object.freeze({
    ACK_REQUIRED: "ACK_REQUIRED",
    INVALID_PAYLOAD: "INVALID_PAYLOAD",
    CONVERSATION_UNAVAILABLE: "CONVERSATION_UNAVAILABLE",
    MESSAGE_CONFLICT: "MESSAGE_CONFLICT",
    CHAT_UNAVAILABLE: "CHAT_UNAVAILABLE"
});

const MAX_CONVERSATION_ID = 2147483647;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidConversationId(conversationId) {
    return Number.isSafeInteger(conversationId)
        && conversationId >= 1
        && conversationId <= MAX_CONVERSATION_ID;
}

function parseConversationPayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return null;
    }

    const keys = Object.keys(payload);
    if (keys.length !== 1 || keys[0] !== "conversationId") {
        return null;
    }

    const { conversationId } = payload;
    if (!isValidConversationId(conversationId)) return null;

    return { conversationId };
}

function parseSendMessagePayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return null;
    }

    const keys = Object.keys(payload);
    if (keys.length !== 3
        || !keys.includes("conversationId")
        || !keys.includes("content")
        || !keys.includes("clientMessageId")) {
        return null;
    }

    const { conversationId, content, clientMessageId } = payload;
    const contentValidation = validateChatMessageContent(content);
    if (!isValidConversationId(conversationId)
        || contentValidation.error !== null
        || typeof clientMessageId !== "string"
        || !UUID_PATTERN.test(clientMessageId)) {
        return null;
    }

    return {
        conversationId,
        content: contentValidation.normalizedContent,
        clientMessageId
    };
}

function conversationRoomName(conversationId) {
    return `conversation:${conversationId}`;
}

module.exports = {
    CHAT_EVENTS,
    CHAT_ERROR_CODES,
    parseConversationPayload,
    parseSendMessagePayload,
    conversationRoomName
};
