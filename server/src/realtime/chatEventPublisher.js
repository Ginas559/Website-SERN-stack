const {
    CHAT_EVENTS,
    conversationRoomName
} = require("./chatEventContract");
const chatService = require("../services/chatService");

let socketServer = null;
const accessLocks = new Map();

function registerSocketServer(io) {
    socketServer = io;
}

async function withAccessLocks(lockKeys, operation) {
    const keys = [...new Set(lockKeys.filter(Boolean).map(String))].sort();
    const acquire = (index) => {
        if (index === keys.length) return operation();
        const key = keys[index];
        const previous = accessLocks.get(key) || Promise.resolve();
        let release;
        const current = new Promise((resolve) => {
            release = resolve;
        });
        accessLocks.set(key, current);
        return previous.then(async () => {
            try {
                return await acquire(index + 1);
            } finally {
                release();
                if (accessLocks.get(key) === current) accessLocks.delete(key);
            }
        });
    };
    return acquire(0);
}

function userLockKey(userId) {
    return `user:${userId}`;
}

async function withUserAccessLock(userId, operation) {
    return withAccessLocks([userLockKey(userId)], operation);
}

async function withUserAccessLocks(userIds, operation) {
    return withAccessLocks(userIds.filter(Boolean).map(userLockKey), operation);
}

async function withBranchAccessLock(branchId, operation) {
    return withAccessLocks([`branch:${branchId}`], operation);
}

function revokeUserSockets(userIds) {
    const rooms = [...new Set(userIds.filter(Boolean).map((id) => `user:${id}`))];
    if (rooms.length === 0) return;
    if (!socketServer) {
        throw new Error("Cannot revoke Socket.IO connections before the server is registered.");
    }

    try {
        socketServer.in(rooms).disconnectSockets(true);
    } catch (error) {
        console.error("Failed to revoke Socket.IO connections after user access changed:", error);
        throw error;
    }
}

async function publishToConversation(event, payload, projectPayload = (value) => value) {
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
