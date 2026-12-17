const { Server } = require("socket.io");
const { clientUrl } = require("../config/config");
const { authenticateAccessToken } = require("../middleware/authMiddleware");
const { assertChatRole } = require("../services/chatPolicy");

function createSocketError(code, message) {
    const error = new Error(message);
    error.data = { code };
    return error;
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

    return io;
}

module.exports = createChatSocket;
