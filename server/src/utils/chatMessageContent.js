const MAX_CHAT_MESSAGE_LENGTH = 2000;

function validateChatMessageContent(content, { allowEmpty = false } = {}) {
    if (allowEmpty && (content === undefined || content === null)) {
        return { normalizedContent: "", error: null };
    }
    if (typeof content !== "string") {
        return { normalizedContent: content, error: "invalid_type" };
    }

    const normalizedContent = content.trim();
    if (!normalizedContent && !allowEmpty) {
        return { normalizedContent, error: "empty" };
    }
    if (normalizedContent.length > MAX_CHAT_MESSAGE_LENGTH) {
        return { normalizedContent, error: "too_long" };
    }

    return { normalizedContent, error: null };
}

function normalizeChatMessageContent(content, options = {}) {
    return validateChatMessageContent(content, options).normalizedContent;
}

module.exports = {
    validateChatMessageContent,
    normalizeChatMessageContent
};
