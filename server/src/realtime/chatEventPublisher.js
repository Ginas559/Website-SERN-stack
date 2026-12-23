const {
    CHAT_EVENTS,
    conversationRoomName
} = require("./chatEventContract");
const chatService = require("../services/chatService");
const {
    registerSocketServer,
    getSocketServer,
    userRoomName,
    withAccessLocks,
    withUserAccessLock,
    withUserAccessLocks,
    withBranchAccessLock,
    revokeUserSockets
} = require("./shared/socketServer");

async function publishToConversation(event, payload, projectPayload = (value) => value, extraRecipientIds = []) {
    const socketServer = getSocketServer();
    if (!socketServer) return false;

    const room = conversationRoomName(payload.conversationId);
    try {
        const recipients = await socketServer.in(room)
            .fetchSockets();
        const recipientsByUser = new Map();
        const seenSocketIds = new Set();
        const addSocket = (socket) => {
            const userId = socket.data.user?.id;
            if (!userId) return;
            if (socket.id && seenSocketIds.has(socket.id)) return;
            if (socket.id) seenSocketIds.add(socket.id);
            const key = String(userId);
            const userSockets = recipientsByUser.get(key) || [];
            userSockets.push(socket);
            recipientsByUser.set(key, userSockets);
        };
        for (const socket of recipients) {
            addSocket(socket);
        }

        if (Array.isArray(extraRecipientIds) && extraRecipientIds.length > 0) {
            const userRooms = [...new Set(
                extraRecipientIds
                    .filter((id) => typeof id === "string" && id.trim())
                    .map((id) => userRoomName(id.trim()))
            )];
            if (userRooms.length > 0) {
                const userSockets = await socketServer.in(userRooms).fetchSockets();
                for (const socket of userSockets) {
                    addSocket(socket);
                }
            }
        }

        const hasUserRoom = (socket) => (
            Array.isArray(extraRecipientIds) && extraRecipientIds.length > 0
            && extraRecipientIds.some((id) => (
                typeof id === "string"
                && id.trim().toLowerCase() === String(socket.data.user?.id || "").toLowerCase()
            ))
        );

        await Promise.all([...recipientsByUser].map(([userId, userSockets]) => (
            withUserAccessLock(userId, async () => {
                const activeSockets = userSockets.filter((socket) => (
                    socket.connected && (socket.rooms.has(room) || hasUserRoom(socket))
                ));
                if (activeSockets.length === 0) return;
                try {
                    await chatService.authorizeConversationAccess(userId, payload.conversationId);
                } catch (error) {
                    if (error.statusCode === 403 || error.statusCode === 404) {
                        await Promise.all(
                            activeSockets
                                .filter((socket) => socket.rooms.has(room))
                                .map((socket) => socket.leave(room))
                        );
                        return;
                    }
                    console.error(`Failed to verify Socket.IO recipient access for ${event}:`, error);
                    return;
                }

                for (const socket of activeSockets) {
                    if (!socket.connected || (!socket.rooms.has(room) && !hasUserRoom(socket))) continue;
                    socket.emit(event, projectPayload(payload, socket));
                }
            })
        )));
        return true;
    } catch (error) {
        console.error(`Failed to publish ${event} to a chat conversation:`, error);
        return false;
    }
}

async function publishMessage(message, recipientIds = []) {
    return publishToConversation(
        CHAT_EVENTS.MESSAGE,
        message,
        (value, socket) => chatService.projectMessageForRole(value, socket.data.user?.role),
        recipientIds
    );
}

function publishReadUpdated({ conversationId, readerId, lastReadAt }) {
    return publishToConversation(CHAT_EVENTS.READ_UPDATED, {
        conversationId,
        readerId,
        lastReadAt
    });
}

module.exports = {
    registerSocketServer,
    withAccessLocks,
    withUserAccessLock,
    withUserAccessLocks,
    withBranchAccessLock,
    revokeUserSockets,
    publishMessage,
    publishReadUpdated
};
