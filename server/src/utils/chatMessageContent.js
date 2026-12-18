const MAX_CHAT_MESSAGE_LENGTH = 2000;

function validateChatMessageContent(content) {
    if (typeof content !== "string") {
        return { normalizedContent: content, error: "invalid_type" };
    }

    const normalizedContent = content.trim();
    if (!normalizedContent) {
        return { normalizedContent, error: "empty" };
    }
    if (normalizedContent.length > MAX_CHAT_MESSAGE_LENGTH) {
        return { normalizedContent, error: "too_long" };
    }

    return { normalizedContent, error: null };
}

function normalizeChatMessageContent(content) {
    return validateChatMessageContent(content).normalizedContent;
}

module.exports = {
    validateChatMessageContent,
    normalizeChatMessageContent
};
