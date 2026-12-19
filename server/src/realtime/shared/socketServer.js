const MAX_TIMEOUT_MS = 2_147_483_647;

let socketServer = null;
const accessLocks = new Map();

function registerSocketServer(io) {
    socketServer = io;
}

function getSocketServer() {
    return socketServer;
}

function userRoomName(userId) {
    return `user:${userId}`;
}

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

function emitToUser(userId, event, payload) {
    if (!socketServer || !userId) return false;
    socketServer.to(userRoomName(userId)).emit(event, payload);
    return true;
}

module.exports = {
    registerSocketServer,
    getSocketServer,
    userRoomName,
    createSocketError,
    disconnectAtAccessTokenExpiry,
    withAccessLocks,
    withUserAccessLock,
    withUserAccessLocks,
    withBranchAccessLock,
    revokeUserSockets,
    emitToUser
};
