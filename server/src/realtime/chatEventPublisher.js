const {
    CHAT_EVENTS,
    conversationRoomName
} = require("./chatEventContract");
const chatService = require("../services/chatService");
const {
    registerSocketServer,
    getSocketServer,
    withAccessLocks,
    withUserAccessLock,
    withUserAccessLocks,
    withBranchAccessLock,
    revokeUserSockets
} = require("./shared/socketServer");

async function publishToConversation(event, payload, projectPayload = (value) => value) {
    const socketServer = getSocketServer();
    if (!socketServer) return false;

    const room = conversationRoomName(payload.conversationId);
    try {
        const recipients = await socketServer.in(room)
            .fetchSockets();
        const recipientsByUser = new Map();
        for (const socket of recipients) {
            const userId = socket.data.user?.id;
            if (!userId) continue;
            const userSockets = recipientsByUser.get(String(userId)) || [];
            userSockets.push(socket);
            recipientsByUser.set(String(userId), userSockets);
        }

        await Promise.all([...recipientsByUser].map(([userId, userSockets]) => (
            withUserAccessLock(userId, async () => {
                const activeSockets = userSockets.filter((socket) => (
                    socket.connected && socket.rooms.has(room)
                ));
                if (activeSockets.length === 0) return;
                try {
                    await chatService.authorizeConversationAccess(userId, payload.conversationId);
                } catch (error) {
                    if (error.statusCode === 403 || error.statusCode === 404) {
                        await Promise.all(activeSockets.map((socket) => socket.leave(room)));
                        return;
                    }
                    console.error(`Failed to verify Socket.IO recipient access for ${event}:`, error);
                    return;
                }

                for (const socket of activeSockets) {
                    if (!socket.connected || !socket.rooms.has(room)) continue;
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

async function publishMessage(message) {
    return publishToConversation(
        CHAT_EVENTS.MESSAGE,
        message,
        (value, socket) => chatService.projectMessageForRole(value, socket.data.user?.role)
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
