const { Server } = require("socket.io");
const { clientUrl } = require("../config/config");
const { authenticateAccessToken } = require("../middleware/authMiddleware");
const { assertChatRole } = require("../services/chatPolicy");
const chatService = require("../services/chatService");
const chatEventPublisher = require("./chatEventPublisher");
const {
    CHAT_EVENTS,
    CHAT_ERROR_CODES,
    parseConversationPayload,
    parseSendMessagePayload,
    conversationRoomName
} = require("./chatEventContract");

const MAX_TIMEOUT_MS = 2_147_483_647;

function createSocketError(code, message) {
    const error = new Error(message);
    error.data = { code };
    return error;
}

function disconnectAtAccessTokenExpiry(socket) {
    const expiresAt = socket.data.user.exp * 1000;
    let timer;

    const clearExpiryTimer = () => {
        clearTimeout(timer);
    };

    const scheduleDisconnect = () => {
        const remainingMs = expiresAt - Date.now();
        if (remainingMs <= 0) {
            socket.disconnect(true);
            return;
        }

        timer = setTimeout(scheduleDisconnect, Math.min(remainingMs, MAX_TIMEOUT_MS));
    };

    socket.once("disconnect", clearExpiryTimer);
    scheduleDisconnect();
}

function userRoomName(userId) {
    return `user:${userId}`;
}

function acknowledgementError(code, message) {
    return {
        success: false,
        error: { code, message }
    };
}

function respond(socket, acknowledge, response) {
    if (typeof acknowledge === "function") {
        acknowledge(response);
        return;
    }

    socket.emit(CHAT_EVENTS.ERROR, response.error);
}

function validateRoomPayload(socket, payload, acknowledge) {
    if (typeof acknowledge !== "function") {
        respond(socket, null, acknowledgementError(
            CHAT_ERROR_CODES.ACK_REQUIRED,
            "An acknowledgement callback is required."
        ));
        return null;
    }

    const input = parseConversationPayload(payload);
    if (!input) {
        respond(socket, acknowledge, acknowledgementError(
            CHAT_ERROR_CODES.INVALID_PAYLOAD,
            "A valid conversationId is required."
        ));
        return null;
    }

    return input;
}

function validateMessagePayload(socket, payload, acknowledge) {
    if (typeof acknowledge !== "function") {
        respond(socket, null, acknowledgementError(
            CHAT_ERROR_CODES.ACK_REQUIRED,
            "An acknowledgement callback is required."
        ));
        return null;
    }

    const input = parseSendMessagePayload(payload);
    if (!input) {
        respond(socket, acknowledge, acknowledgementError(
            CHAT_ERROR_CODES.INVALID_PAYLOAD,
            "A valid conversationId, content, and clientMessageId are required."
        ));
        return null;
    }

    return input;
}

async function operationError(socket, acknowledge, error, conversationId) {
    if (error.statusCode === 403 || error.statusCode === 404) {
        try {
            await socket.leave(conversationRoomName(conversationId));
        } catch (leaveError) {
            console.error("Socket conversation room cleanup failed:", leaveError);
        }
        respond(socket, acknowledge, acknowledgementError(
            CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE,
            "Conversation is not available."
        ));
        return;
    }

    if (error.statusCode === 409) {
        respond(socket, acknowledge, acknowledgementError(
            CHAT_ERROR_CODES.MESSAGE_CONFLICT,
            "The chat operation conflicts with current conversation state."
        ));
        return;
    }

    console.error("Socket chat operation failed:", error);
    respond(socket, acknowledge, acknowledgementError(
        CHAT_ERROR_CODES.CHAT_UNAVAILABLE,
        "Chat is temporarily unavailable."
    ));
}

function createChatSocket(httpServer) {
    const io = new Server(httpServer, {
        cors: {
            origin: clientUrl,
            credentials: true
        },
        allowRequest: (request, callback) => {
            callback(null, request.headers.origin === clientUrl);
        }
    });
    chatEventPublisher.registerSocketServer(io);

    io.use(async (socket, next) => {
        const token = socket.handshake.auth?.token;
        if (typeof token !== "string" || token.length === 0) {
            return next(createSocketError("AUTH_REQUIRED", "Authentication required."));
        }

        let user;
        try {
            user = await authenticateAccessToken(token);
        } catch (error) {
            if (Number(error.statusCode) >= 500 || !error.statusCode) {
                console.error("Socket authentication lookup failed:", error);
                return next(createSocketError(
                    "AUTHENTICATION_UNAVAILABLE",
                    "Authentication is temporarily unavailable."
                ));
            }
            return next(createSocketError("AUTHENTICATION_FAILED", "Authentication failed."));
        }

        try {
            assertChatRole(user.role);
        } catch (error) {
            if (error.statusCode === 403) {
                return next(createSocketError("CHAT_ROLE_FORBIDDEN", "Chat access is not allowed."));
            }
            console.error("Socket role authorization failed:", error);
            return next(createSocketError(
                "AUTHORIZATION_UNAVAILABLE",
                "Authorization is temporarily unavailable."
            ));
        }

        socket.data.user = user;
        return next();
    });

    io.on("connection", (socket) => {
        const authenticatedUserId = socket.data.user.id;
        void chatEventPublisher.withUserAccessLock(authenticatedUserId, async () => {
            if (!socket.connected) return;

            const currentUser = await authenticateAccessToken(socket.handshake.auth?.token);
            assertChatRole(currentUser.role);
            socket.data.user = currentUser;
            await socket.join(userRoomName(currentUser.id));
            if (Number.isFinite(currentUser.exp)) {
                disconnectAtAccessTokenExpiry(socket);
            }
        }).catch((error) => {
            if (Number(error.statusCode) >= 500 || !error.statusCode) {
                console.error("Socket connection access revalidation failed:", error);
            }
            socket.disconnect(true);
        });

        socket.on(CHAT_EVENTS.JOIN, async (payload, acknowledge) => {
            const input = validateRoomPayload(socket, payload, acknowledge);
            if (!input) return;

            const room = conversationRoomName(input.conversationId);
            try {
                const result = await chatEventPublisher.withUserAccessLock(
                    socket.data.user.id,
                    async () => {
                        if (!socket.connected) return null;
                        const access = await chatService.authorizeConversationAccess(
                            socket.data.user.id,
                            input.conversationId
                        );
                        if (!socket.connected) return null;
                        await socket.join(room);
                        return access;
                    }
                );
                if (!result) return;
                respond(socket, acknowledge, {
                    success: true,
                    data: result
                });
            } catch (error) {
                await operationError(socket, acknowledge, error, input.conversationId);
            }
        });

        socket.on(CHAT_EVENTS.LEAVE, async (payload, acknowledge) => {
            const input = validateRoomPayload(socket, payload, acknowledge);
            if (!input) return;

            try {
                await socket.leave(conversationRoomName(input.conversationId));
                respond(socket, acknowledge, {
                    success: true,
                    data: { conversationId: input.conversationId }
                });
            } catch (error) {
                console.error("Socket conversation room leave failed:", error);
                respond(socket, acknowledge, acknowledgementError(
                    CHAT_ERROR_CODES.CHAT_UNAVAILABLE,
                    "Chat is temporarily unavailable."
                ));
            }
        });

        socket.on(CHAT_EVENTS.SEND_MESSAGE, async (payload, acknowledge) => {
            const input = validateMessagePayload(socket, payload, acknowledge);
            if (!input) return;

            try {
                const result = await chatService.sendMessage(
                    socket.data.user.id,
                    input.conversationId,
                    {
                        content: input.content,
                        clientMessageId: input.clientMessageId
                    }
                );
                if (result.created) {
                    await chatEventPublisher.publishMessage(result.message);
                }
                respond(socket, acknowledge, { success: true, data: result });
            } catch (error) {
                await operationError(socket, acknowledge, error, input.conversationId);
            }
        });

        socket.on(CHAT_EVENTS.MARK_READ, async (payload, acknowledge) => {
            const input = validateRoomPayload(socket, payload, acknowledge);
            if (!input) return;

            try {
                const result = await chatService.markRead(
                    socket.data.user.id,
                    input.conversationId
                );
                await chatEventPublisher.publishReadUpdated({
                    ...result,
                    readerId: socket.data.user.id
                });
                respond(socket, acknowledge, { success: true, data: result });
            } catch (error) {
                await operationError(socket, acknowledge, error, input.conversationId);
            }
        });
    });

    return io;
}

module.exports = createChatSocket;
