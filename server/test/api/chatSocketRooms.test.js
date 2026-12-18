const { after, afterEach, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { io: createClient } = require("socket.io-client");
const database = require("../../src/config/connectDB");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

const transactions = [];

class FakeTransaction {
    constructor() {
        this.events = [];
        transactions.push(this);
    }

    async begin() {
        this.events.push("begin");
    }

    async commit() {
        this.events.push("commit");
    }

    async rollback() {
        this.events.push("rollback");
    }
}

const originalConnectDB = database.connectDB;
const originalTransaction = database.sql.Transaction;
database.connectDB = async () => ({});
database.sql.Transaction = FakeTransaction;

process.env.CLIENT_URL = "http://localhost:5173";
setupTestEnv();

const app = require("../../src/app");
const { clientUrl } = require("../../src/config/config");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const chatModel = require("../../src/models/chatModel");
const branchModel = require("../../src/models/branchModel");
const userService = require("../../src/services/userService");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const createChatSocket = require("../../src/realtime/chatSocket");
const chatService = require("../../src/services/chatService");
const { CHAT_EVENTS, CHAT_ERROR_CODES } = require("../../src/realtime/chatEventContract");
const stubs = createStubManager();

const httpServer = http.createServer(app);
const io = createChatSocket(httpServer);
let baseUrl;
let accounts = new Map();
let accessibleConversations = new Set();
let accessLookups = [];

before(async () => {
    httpServer.listen(0, "127.0.0.1");
    await once(httpServer, "listening");
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(async () => {
    await new Promise((resolve, reject) => {
        io.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
    database.connectDB = originalConnectDB;
    database.sql.Transaction = originalTransaction;
});

afterEach(() => {
    stubs.restoreAll();
    accounts = new Map();
    accessibleConversations = new Set();
    accessLookups = [];
    transactions.length = 0;
});

function addAccount(id, role, branchId = null) {
    accounts.set(id, {
        id,
        role,
        branchId,
        branch_id: branchId,
        branchIsDeleted: branchId === null ? null : 0,
        branchIsActive: branchId === null ? null : 1,
        isDelete: 0,
        isVerified: 1,
        username: `user-${id}`,
        fullName: `User ${id}`
    });
}

function stubChatDatabase() {
    stubs.stub(userModel, "findStatusById", async (id) => {
        const account = accounts.get(id);
        return account ? {
            id: account.id,
            role: account.role,
            isDelete: account.isDelete,
            isVerified: account.isVerified
        } : null;
    });
    stubs.stub(chatModel, "getUserContext", async (id) => accounts.get(id) || null);
    stubs.stub(chatModel, "findAccessibleConversation", async (user, conversationId) => {
        accessLookups.push({
            userId: user.id,
            role: user.role,
            branchId: user.branchId,
            conversationId
        });
        return accessibleConversations.has(`${user.id}:${conversationId}`)
            ? {
                id: conversationId,
                conversationType: "CUSTOMER_BRANCH",
                branchIsActive: 1,
                branchIsDeleted: 0
            }
            : null;
    });
}

function stubMessagePersistence({ failTouch = false, failRead = false } = {}) {
    const savedMessages = new Map();
    let messageId = 1000;
    const messageKey = (conversationId, senderId, clientMessageId) =>
        `${conversationId}:${senderId}:${clientMessageId}`;

    stubs.stub(chatModel, "findMessageByClientId", async (conversationId, senderId, clientMessageId) =>
        savedMessages.get(messageKey(conversationId, senderId, clientMessageId)) || null);
    stubs.stub(chatModel, "createMessage", async ({
        conversationId,
        senderId,
        content,
        clientMessageId
    }) => {
        const sender = accounts.get(senderId);
        const message = {
            id: messageId++,
            conversationId,
            senderId,
            senderName: sender.fullName,
            senderUsername: sender.username,
            senderRole: sender.role,
            content,
            clientMessageId,
            createdAt: "2026-12-17T00:00:00.000Z"
        };
        savedMessages.set(messageKey(conversationId, senderId, clientMessageId), message);
        return message;
    });
    stubs.stub(chatModel, "touchConversation", async () => {
        if (failTouch) throw new Error("conversation update failed");
    });
    stubs.stub(chatModel, "updateLastRead", async () => {
        if (failRead) throw new Error("read state update failed");
        return "2026-12-17T00:00:00.000Z";
    });
}

function accessToken(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });
}

async function connectSocket(id, tokenRole) {
    let resolveServerSocket;
    const serverSocketPromise = new Promise((resolve) => {
        resolveServerSocket = resolve;
    });
    const onServerConnection = (socket) => resolveServerSocket(socket);
    io.once("connection", onServerConnection);

    const socket = createClient(baseUrl, {
        extraHeaders: { Origin: clientUrl },
        auth: { token: accessToken(id, tokenRole) },
        reconnection: false,
        timeout: 3000
    });

    try {
        await new Promise((resolve, reject) => {
            socket.once("connect", resolve);
            socket.once("connect_error", reject);
        });
        return { socket, serverSocket: await serverSocketPromise };
    } catch (error) {
        io.off("connection", onServerConnection);
        socket.disconnect();
        throw error;
    }
}

function emitAck(socket, event, payload, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`Timed out waiting for ${event} acknowledgement.`));
        }, timeoutMs);
        socket.emit(event, payload, (response) => {
            clearTimeout(timer);
            resolve(response);
        });
    });
}

function nextEvent(socket, event) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, onEvent);
            reject(new Error(`Timed out waiting for ${event}.`));
        }, 3000);
        const onEvent = (payload) => {
            clearTimeout(timer);
            resolve(payload);
        };
        socket.once(event, onEvent);
    });
}

async function assertNoEvent(socket, event) {
    let received = false;
    const onEvent = () => {
        received = true;
    };
    socket.on(event, onEvent);
    await new Promise((resolve) => setTimeout(resolve, 40));
    socket.off(event, onEvent);
    assert.equal(received, false);
}

function roomName(conversationId) {
    return `conversation:${conversationId}`;
}

describe("Socket.IO conversation rooms", () => {
    it("allows a Customer to join only an authorized conversation using the DB-backed identity", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:51`);
        stubChatDatabase();

        const { socket, serverSocket } = await connectSocket(customerId, "Admin");
        try {
            assert.equal(serverSocket.data.user.role, "Customer");
            assert.equal(serverSocket.rooms.has(`user:${customerId}`), true);

            const allowed = await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 51 });
            const denied = await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 52 });

            assert.deepEqual(allowed, { success: true, data: { conversationId: 51 } });
            assert.deepEqual(denied, {
                success: false,
                error: {
                    code: CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE,
                    message: "Conversation is not available."
                }
            });
            assert.equal(serverSocket.rooms.has(roomName(51)), true);
            assert.equal(serverSocket.rooms.has(roomName(52)), false);
            assert.deepEqual(accessLookups.map((lookup) => lookup.userId), [customerId, customerId]);
        } finally {
            socket.disconnect();
        }
    });

    it("uses the current Employee branch context when checking branch conversation access", async () => {
        const sameBranchId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const otherBranchId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(sameBranchId, "Employee", 7);
        addAccount(otherBranchId, "Employee", 8);
        accessibleConversations.add(`${sameBranchId}:61`);
        stubChatDatabase();

        const sameBranch = await connectSocket(sameBranchId, "Customer");
        const otherBranch = await connectSocket(otherBranchId, "Employee");
        try {
            const allowed = await emitAck(
                sameBranch.socket,
                CHAT_EVENTS.JOIN,
                { conversationId: 61 }
            );
            const denied = await emitAck(
                otherBranch.socket,
                CHAT_EVENTS.JOIN,
                { conversationId: 61 }
            );

            assert.equal(allowed.success, true);
            assert.equal(denied.error.code, CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE);
            assert.equal(sameBranch.serverSocket.rooms.has(roomName(61)), true);
            assert.equal(otherBranch.serverSocket.rooms.has(roomName(61)), false);
            assert.deepEqual(accessLookups.map(({ role, branchId }) => ({ role, branchId })), [
                { role: "Employee", branchId: 7 },
                { role: "Employee", branchId: 8 }
            ]);
        } finally {
            sameBranch.socket.disconnect();
            otherBranch.socket.disconnect();
        }
    });

    it("uses ChatService authorization outcomes for Manager and Admin joins", async () => {
        const managerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const adminId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(managerId, "Manager", 7);
        addAccount(adminId, "Admin");
        accessibleConversations.add(`${managerId}:71`);
        accessibleConversations.add(`${adminId}:72`);
        stubChatDatabase();

        const manager = await connectSocket(managerId, "Manager");
        const admin = await connectSocket(adminId, "Admin");
        try {
            const managerAllowed = await emitAck(manager.socket, CHAT_EVENTS.JOIN, { conversationId: 71 });
            const managerDenied = await emitAck(manager.socket, CHAT_EVENTS.JOIN, { conversationId: 72 });
            const adminAllowed = await emitAck(admin.socket, CHAT_EVENTS.JOIN, { conversationId: 72 });
            const adminDenied = await emitAck(admin.socket, CHAT_EVENTS.JOIN, { conversationId: 71 });

            assert.equal(managerAllowed.success, true);
            assert.equal(managerDenied.success, false);
            assert.equal(adminAllowed.success, true);
            assert.equal(adminDenied.success, false);
            assert.deepEqual(accessLookups.map(({ role }) => role), [
                "Manager",
                "Manager",
                "Admin",
                "Admin"
            ]);
        } finally {
            manager.socket.disconnect();
            admin.socket.disconnect();
        }
    });

    it("rejects malformed or forged payloads before calling ChatService", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(customerId, "Customer");
        try {
            for (const payload of [
                null,
                [],
                {},
                { conversationId: 81, userId: "another-user" },
                { conversationId: 81, senderId: "another-user" },
                { conversationId: 81, role: "Admin" },
                { conversationId: 81, branchId: 9 },
                { conversationId: 81, room: roomName(82) },
                { conversationId: 0 },
                { conversationId: "81" },
                { conversationId: 2147483648 }
            ]) {
                const result = await emitAck(socket, CHAT_EVENTS.JOIN, payload);
                assert.equal(result.success, false);
                assert.equal(result.error.code, CHAT_ERROR_CODES.INVALID_PAYLOAD);
            }

            assert.equal(accessLookups.length, 0);
            assert.equal(serverSocket.rooms.has(roomName(81)), false);
            assert.equal(serverSocket.rooms.has(roomName(82)), false);
        } finally {
            socket.disconnect();
        }
    });

    it("rejects invalid message content with INVALID_PAYLOAD before calling ChatService", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        stubChatDatabase();
        let sendCalls = 0;
        stubs.stub(chatService, "sendMessage", async () => {
            sendCalls += 1;
            return { created: true, message: {} };
        });

        const { socket } = await connectSocket(customerId, "Customer");
        try {
            for (const content of [
                "",
                " \t ",
                "x".repeat(2001),
                ` ${"x".repeat(2001)} `,
                42
            ]) {
                const result = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, {
                    conversationId: 81,
                    content,
                    clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
                });
                assert.equal(result.success, false);
                assert.equal(result.error.code, CHAT_ERROR_CODES.INVALID_PAYLOAD);
            }

            assert.equal(sendCalls, 0);
        } finally {
            socket.disconnect();
        }
    });

    it("rechecks duplicate joins and removes existing membership when access is denied", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:91`);
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(customerId, "Customer");
        try {
            const first = await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 91 });
            assert.equal(first.success, true);
            assert.equal(serverSocket.rooms.has(roomName(91)), true);

            accessibleConversations.delete(`${customerId}:91`);
            const second = await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 91 });

            assert.equal(second.success, false);
            assert.equal(second.error.code, CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE);
            assert.equal(serverSocket.rooms.has(roomName(91)), false);
            assert.equal(accessLookups.length, 2);
        } finally {
            socket.disconnect();
        }
    });

    it("does not deliver message or read events after conversation access is revoked", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:96`);
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(customerId, "Customer");
        try {
            await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 96 });
            accessibleConversations.delete(`${customerId}:96`);

            const message = {
                id: 1001,
                conversationId: 96,
                senderId: "another-user",
                senderRole: "Employee",
                content: "private",
                clientMessageId: "e8f62e61-5fd5-49f4-a4bd-9b7508de2ee3"
            };
            await chatEventPublisher.publishMessage(message);
            await chatEventPublisher.publishReadUpdated({
                conversationId: 96,
                readerId: "another-user",
                lastReadAt: "2026-12-18T00:00:00.000Z"
            });

            await assertNoEvent(socket, CHAT_EVENTS.MESSAGE);
            await assertNoEvent(socket, CHAT_EVENTS.READ_UPDATED);
            assert.equal(serverSocket.rooms.has(roomName(96)), false);
        } finally {
            socket.disconnect();
        }
    });

    it("disconnects a transferred Employee from the old branch conversation and preserves unrelated access", async () => {
        const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const peerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(employeeId, "Employee", 7);
        addAccount(peerId, "Employee", 7);
        accessibleConversations.add(`${employeeId}:961`);
        accessibleConversations.add(`${peerId}:961`);
        stubChatDatabase();
        stubMessagePersistence();

        stubs.stub(userModel, "findByIdAdmin", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "findStaffByIdForUpdate", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "updateStaffAssignment", async (id, assignment) => {
            Object.assign(accounts.get(id), {
                role: assignment.role,
                branch_id: assignment.branchId,
                branchId: assignment.branchId
            });
            accessibleConversations.delete(`${id}:961`);
            return { ...accounts.get(id) };
        });
        stubs.stub(branchModel, "findByIdForUpdate", async (id) => ({
            id,
            code: `BR-${id}`,
            is_active: 1,
            isDelete: 0
        }));

        const firstTab = await connectSocket(employeeId, "Employee");
        const secondTab = await connectSocket(employeeId, "Employee");
        const unrelated = await connectSocket(peerId, "Employee");
        try {
            await Promise.all([
                emitAck(firstTab.socket, CHAT_EVENTS.JOIN, { conversationId: 961 }),
                emitAck(secondTab.socket, CHAT_EVENTS.JOIN, { conversationId: 961 }),
                emitAck(unrelated.socket, CHAT_EVENTS.JOIN, { conversationId: 961 })
            ]);
            const firstDisconnected = once(firstTab.socket, "disconnect");
            const secondDisconnected = once(secondTab.socket, "disconnect");

            await userService.transferStaffBranch(employeeId, {
                branchId: 8,
                reason: "Branch transfer"
            }, "admin-id");
            await Promise.all([firstDisconnected, secondDisconnected]);

            assert.equal(firstTab.socket.connected, false);
            assert.equal(secondTab.socket.connected, false);
            assert.equal(unrelated.socket.connected, true);
            assert.equal(unrelated.serverSocket.rooms.has(roomName(961)), true);
            assert.deepEqual(transactions.at(-1).events, ["begin", "commit"]);

            const reconnecting = new Promise((resolve, reject) => {
                firstTab.socket.once("connect", resolve);
                firstTab.socket.once("connect_error", reject);
            });
            firstTab.socket.connect();
            await reconnecting;
            const denied = await emitAck(firstTab.socket, CHAT_EVENTS.JOIN, { conversationId: 961 });
            assert.equal(denied.success, false);
            assert.equal(denied.error.code, CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE);
            assert.equal(accessLookups.at(-1).branchId, 8);

            const delivered = nextEvent(unrelated.socket, CHAT_EVENTS.MESSAGE);
            await chatEventPublisher.publishMessage({
                id: 1002,
                conversationId: 961,
                senderId: "another-user",
                senderRole: "Employee",
                content: "authorized peer",
                clientMessageId: "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9"
            });
            assert.equal((await delivered).content, "authorized peer");
        } finally {
            firstTab.socket.disconnect();
            secondTab.socket.disconnect();
            unrelated.socket.disconnect();
        }
    });

    it("revokes all of one user's tabs after a committed role change and permits reconnect with current role", async () => {
        const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const peerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(employeeId, "Employee", 7);
        addAccount(peerId, "Employee", 7);
        accessibleConversations.add(`${employeeId}:97`);
        accessibleConversations.add(`${peerId}:97`);
        stubChatDatabase();
        stubMessagePersistence();

        stubs.stub(userModel, "findByIdAdmin", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "findStaffByIdForUpdate", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "updateStaffAssignment", async (id, assignment) => {
            Object.assign(accounts.get(id), {
                role: assignment.role,
                branch_id: assignment.branchId,
                branchId: assignment.branchId
            });
            return { ...accounts.get(id) };
        });
        stubs.stub(userModel, "findActiveManagerByBranchForUpdate", async () => null);
        stubs.stub(branchModel, "findByIdForUpdate", async (id) => ({
            id,
            is_active: 1,
            isDelete: 0
        }));
        stubs.stub(branchModel, "countVerifiedManagers", async (branchId) => [...accounts.values()]
            .filter((account) => account.role === "Manager"
                && Number(account.branch_id) === Number(branchId)
                && Number(account.isDelete) === 0
                && Number(account.isVerified) === 1).length);

        const firstTab = await connectSocket(employeeId, "Employee");
        const secondTab = await connectSocket(employeeId, "Employee");
        const unrelated = await connectSocket(peerId, "Employee");
        try {
            await Promise.all([
                emitAck(firstTab.socket, CHAT_EVENTS.JOIN, { conversationId: 97 }),
                emitAck(secondTab.socket, CHAT_EVENTS.JOIN, { conversationId: 97 }),
                emitAck(unrelated.socket, CHAT_EVENTS.JOIN, { conversationId: 97 })
            ]);
            const firstDisconnected = once(firstTab.serverSocket, "disconnect");
            const secondDisconnected = once(secondTab.serverSocket, "disconnect");
            const firstClientDisconnected = once(firstTab.socket, "disconnect");
            const secondClientDisconnected = once(secondTab.socket, "disconnect");

            await userService.changeStaffRole(employeeId, {
                role: "Manager",
                reason: "Role changed"
            }, "admin-id");
            await Promise.all([
                firstDisconnected,
                secondDisconnected,
                firstClientDisconnected,
                secondClientDisconnected
            ]);

            assert.equal(firstTab.socket.connected, false);
            assert.equal(secondTab.socket.connected, false);
            assert.equal(unrelated.socket.connected, true);
            assert.equal(unrelated.serverSocket.rooms.has(roomName(97)), true);

            const reconnectedServerSocket = new Promise((resolve) => {
                io.once("connection", resolve);
            });
            const reconnected = new Promise((resolve, reject) => {
                firstTab.socket.once("connect", resolve);
                firstTab.socket.once("connect_error", reject);
            });
            firstTab.socket.connect();
            await Promise.all([reconnected, Promise.resolve()]);
            const newServerSocket = await reconnectedServerSocket;
            assert.equal(newServerSocket.data.user.role, "Manager");

            const messageEvent = nextEvent(unrelated.socket, CHAT_EVENTS.MESSAGE);
            const sent = await emitAck(unrelated.socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 97,
                content: "still authorized",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            });
            assert.equal(sent.success, true);
            assert.equal((await messageEvent).content, "still authorized");
        } finally {
            firstTab.socket.disconnect();
            secondTab.socket.disconnect();
            unrelated.socket.disconnect();
        }
    });

    it("disconnects every tab when an account is blocked and leaves unrelated sockets connected", async () => {
        const blockedId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const peerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(blockedId, "Employee", 7);
        addAccount(peerId, "Employee", 7);
        accessibleConversations.add(`${blockedId}:971`);
        accessibleConversations.add(`${peerId}:971`);
        stubChatDatabase();

        stubs.stub(userModel, "findByIdAdmin", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "findStaffByIdForUpdate", async (id) => ({ ...accounts.get(id) }));
        stubs.stub(userModel, "block", async (id) => {
            accounts.get(id).isDelete = 1;
            return { ...accounts.get(id) };
        });
        stubs.stub(userModel, "revokeUserRefreshTokens", async () => {});
        stubs.stub(branchModel, "findByIdForUpdate", async (id) => ({
            id,
            is_active: 1,
            isDelete: 0
        }));

        const firstTab = await connectSocket(blockedId, "Employee");
        const secondTab = await connectSocket(blockedId, "Employee");
        const unrelated = await connectSocket(peerId, "Employee");
        try {
            await Promise.all([
                emitAck(firstTab.socket, CHAT_EVENTS.JOIN, { conversationId: 971 }),
                emitAck(secondTab.socket, CHAT_EVENTS.JOIN, { conversationId: 971 }),
                emitAck(unrelated.socket, CHAT_EVENTS.JOIN, { conversationId: 971 })
            ]);
            const firstDisconnected = once(firstTab.socket, "disconnect");
            const secondDisconnected = once(secondTab.socket, "disconnect");

            await userService.blockUser(blockedId, {}, "admin-id");
            await Promise.all([firstDisconnected, secondDisconnected]);

            assert.equal(firstTab.socket.connected, false);
            assert.equal(secondTab.socket.connected, false);
            assert.equal(unrelated.socket.connected, true);

            const reconnectError = new Promise((resolve, reject) => {
                firstTab.socket.once("connect_error", resolve);
                firstTab.socket.once("connect", () => reject(new Error("Blocked account reconnected.")));
            });
            firstTab.socket.connect();
            const error = await reconnectError;
            assert.equal(error.data.code, "AUTHENTICATION_FAILED");
        } finally {
            firstTab.socket.disconnect();
            secondTab.socket.disconnect();
            unrelated.socket.disconnect();
        }
    });

    it("serializes an in-flight join behind a committed access revocation", async () => {
        const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(employeeId, "Employee", 7);
        accessibleConversations.add(`${employeeId}:98`);
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(employeeId, "Employee");

        let releaseMutation;
        let mutationLocked;
        const lockAcquired = new Promise((resolve) => {
            mutationLocked = resolve;
        });
        const mutationGate = new Promise((resolve) => {
            releaseMutation = resolve;
        });
        const mutation = chatEventPublisher.withUserAccessLock(employeeId, async () => {
            mutationLocked();
            await mutationGate;
            accounts.get(employeeId).role = "Shipper";
            accessibleConversations.delete(`${employeeId}:98`);
            chatEventPublisher.revokeUserSockets([employeeId]);
        });

        try {
            await lockAcquired;
            const joinRequest = emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 98 }, 1000);
            releaseMutation();
            await mutation;
            await assert.rejects(joinRequest, /disconnected|Timed out/);
            assert.equal(socket.connected, false);
            assert.equal(serverSocket.rooms.has(roomName(98)), false);

            const reconnected = new Promise((resolve, reject) => {
                socket.once("connect", resolve);
                socket.once("connect_error", reject);
            });
            socket.connect();
            await assert.rejects(reconnected, (error) => error.data.code === "CHAT_ROLE_FORBIDDEN");
        } finally {
            releaseMutation();
            socket.disconnect();
        }
    });

    it("revalidates a handshake that completes while the account mutation is pending", async () => {
        const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(employeeId, "Employee", 7);
        stubChatDatabase();

        let releaseMutation;
        let mutationLocked;
        const lockAcquired = new Promise((resolve) => {
            mutationLocked = resolve;
        });
        const mutationGate = new Promise((resolve) => {
            releaseMutation = resolve;
        });
        const mutation = chatEventPublisher.withUserAccessLock(employeeId, async () => {
            mutationLocked();
            await mutationGate;
            accounts.get(employeeId).role = "Shipper";
            chatEventPublisher.revokeUserSockets([employeeId]);
        });

        let connectingSocket;
        try {
            await lockAcquired;
            const connected = await connectSocket(employeeId, "Employee");
            connectingSocket = connected.socket;
            const serverDisconnected = once(connected.serverSocket, "disconnect");
            const clientDisconnected = once(connected.socket, "disconnect");

            releaseMutation();
            await mutation;
            await Promise.all([serverDisconnected, clientDisconnected]);

            assert.equal(connected.serverSocket.rooms.has(`user:${employeeId}`), false);
            assert.equal(connected.socket.connected, false);

            const reconnectError = new Promise((resolve, reject) => {
                connected.socket.once("connect_error", resolve);
                connected.socket.once("connect", () => reject(new Error("Revoked role reconnected.")));
            });
            connected.socket.connect();
            const error = await reconnectError;
            assert.equal(error.data.code, "CHAT_ROLE_FORBIDDEN");
        } finally {
            releaseMutation();
            await mutation;
            connectingSocket?.disconnect();
        }
    });

    it("leaves only the requesting socket's room membership and treats duplicate leave as safe", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:101`);
        stubChatDatabase();
        const first = await connectSocket(customerId, "Customer");
        const second = await connectSocket(customerId, "Customer");
        try {
            await emitAck(first.socket, CHAT_EVENTS.JOIN, { conversationId: 101 });
            await emitAck(second.socket, CHAT_EVENTS.JOIN, { conversationId: 101 });

            const left = await emitAck(first.socket, CHAT_EVENTS.LEAVE, { conversationId: 101 });
            const repeatedLeave = await emitAck(first.socket, CHAT_EVENTS.LEAVE, { conversationId: 101 });
            const forgedLeave = await emitAck(first.socket, CHAT_EVENTS.LEAVE, {
                conversationId: 101,
                room: `user:${customerId}`
            });

            assert.equal(left.success, true);
            assert.equal(repeatedLeave.success, true);
            assert.equal(forgedLeave.error.code, CHAT_ERROR_CODES.INVALID_PAYLOAD);
            assert.equal(first.serverSocket.rooms.has(roomName(101)), false);
            assert.equal(second.serverSocket.rooms.has(roomName(101)), true);
            assert.equal(second.serverSocket.rooms.has(`user:${customerId}`), true);
        } finally {
            first.socket.disconnect();
            second.socket.disconnect();
        }
    });

    it("cleans up user and conversation room membership on disconnect", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:111`);
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(customerId, "Customer");
        const disconnected = once(serverSocket, "disconnect");

        try {
            await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 111 });
            assert.equal(serverSocket.rooms.has(`user:${customerId}`), true);
            assert.equal(serverSocket.rooms.has(roomName(111)), true);

            socket.disconnect();
            await disconnected;

            assert.equal(io.sockets.adapter.rooms.has(`user:${customerId}`), false);
            assert.equal(io.sockets.adapter.rooms.has(roomName(111)), false);
        } finally {
            socket.disconnect();
        }
    });

    it("requires an acknowledgement callback before processing a join", async () => {
        const customerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${customerId}:121`);
        stubChatDatabase();
        const { socket, serverSocket } = await connectSocket(customerId, "Customer");
        try {
            const errorEvent = new Promise((resolve) => {
                socket.once(CHAT_EVENTS.ERROR, resolve);
            });
            socket.emit(CHAT_EVENTS.JOIN, { conversationId: 121 });
            const error = await errorEvent;

            assert.deepEqual(error, {
                code: CHAT_ERROR_CODES.ACK_REQUIRED,
                message: "An acknowledgement callback is required."
            });
            assert.equal(accessLookups.length, 0);
            assert.equal(serverSocket.rooms.has(roomName(121)), false);
        } finally {
            socket.disconnect();
        }
    });

    it("sends a message through ChatService and broadcasts only the committed server-authored message", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const receiverId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(senderId, "Customer");
        addAccount(receiverId, "Employee", 7);
        accessibleConversations.add(`${senderId}:131`);
        accessibleConversations.add(`${receiverId}:131`);
        stubChatDatabase();
        stubMessagePersistence();

        const sender = await connectSocket(senderId, "Admin");
        const receiver = await connectSocket(receiverId, "Employee");
        try {
            await emitAck(sender.socket, CHAT_EVENTS.JOIN, { conversationId: 131 });
            await emitAck(receiver.socket, CHAT_EVENTS.JOIN, { conversationId: 131 });
            const senderMessage = nextEvent(sender.socket, CHAT_EVENTS.MESSAGE);
            const receiverMessage = nextEvent(receiver.socket, CHAT_EVENTS.MESSAGE);

            const result = await emitAck(sender.socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 131,
                content: "  Hello from Socket  ",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            });
            const [senderEvent, receiverEvent] = await Promise.all([senderMessage, receiverMessage]);

            assert.equal(result.success, true);
            assert.equal(result.data.created, true);
            assert.equal(result.data.message.senderId, senderId);
            assert.equal(result.data.message.content, "Hello from Socket");
            assert.deepEqual(senderEvent, result.data.message);
            assert.deepEqual(receiverEvent, result.data.message);
            assert.equal(transactions.at(-1).events.at(-1), "commit");
        } finally {
            sender.socket.disconnect();
            receiver.socket.disconnect();
        }
    });

    it("preserves Customer message-history privacy for Employee messages in realtime", async () => {
        const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const customerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(employeeId, "Employee", 7);
        addAccount(customerId, "Customer");
        accessibleConversations.add(`${employeeId}:136`);
        accessibleConversations.add(`${customerId}:136`);
        stubChatDatabase();
        stubMessagePersistence();

        const employee = await connectSocket(employeeId, "Employee");
        const customer = await connectSocket(customerId, "Customer");
        try {
            await emitAck(employee.socket, CHAT_EVENTS.JOIN, { conversationId: 136 });
            await emitAck(customer.socket, CHAT_EVENTS.JOIN, { conversationId: 136 });
            const employeeMessage = nextEvent(employee.socket, CHAT_EVENTS.MESSAGE);
            const customerMessage = nextEvent(customer.socket, CHAT_EVENTS.MESSAGE);
            const result = await emitAck(employee.socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 136,
                content: "Branch support response",
                clientMessageId: "e8f62e61-5fd5-49f4-a4bd-9b7508de2ee3"
            });
            const [employeeEvent, customerEvent] = await Promise.all([
                employeeMessage,
                customerMessage
            ]);

            assert.equal(result.data.message.senderName, `User ${employeeId}`);
            assert.equal(employeeEvent.senderName, result.data.message.senderName);
            assert.equal(customerEvent.senderName, null);
            assert.equal(customerEvent.senderUsername, null);
            assert.equal(customerEvent.senderRole, "Employee");
            assert.equal(customerEvent.content, "Branch support response");
        } finally {
            employee.socket.disconnect();
            customer.socket.disconnect();
        }
    });

    it("rejects sender spoofing and conversations that ChatService does not authorize", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(senderId, "Customer");
        accessibleConversations.add(`${senderId}:141`);
        stubChatDatabase();
        stubMessagePersistence();
        const { socket, serverSocket } = await connectSocket(senderId, "Customer");
        try {
            const joined = await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 141 });
            assert.equal(joined.success, true);

            accessibleConversations.delete(`${senderId}:141`);
            const spoofed = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 141,
                content: "forged",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219",
                senderId: "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9",
                role: "Admin",
                branchId: 99
            });
            assert.equal(spoofed.error.code, CHAT_ERROR_CODES.INVALID_PAYLOAD);
            assert.equal(accessLookups.length, 1);

            const denied = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 141,
                content: "not authorized",
                clientMessageId: "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9"
            });
            assert.equal(denied.error.code, CHAT_ERROR_CODES.CONVERSATION_UNAVAILABLE);
            await assertNoEvent(socket, CHAT_EVENTS.MESSAGE);
            assert.equal(serverSocket.rooms.has(roomName(141)), false);
            assert.equal(accessLookups.length, 2);
        } finally {
            socket.disconnect();
        }
    });

    it("does not broadcast when the message transaction fails", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(senderId, "Customer");
        accessibleConversations.add(`${senderId}:151`);
        stubChatDatabase();
        stubMessagePersistence({ failTouch: true });
        const { socket } = await connectSocket(senderId, "Customer");
        try {
            await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 151 });
            const failed = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 151,
                content: "will rollback",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            });

            assert.equal(failed.success, false);
            assert.equal(failed.error.code, CHAT_ERROR_CODES.CHAT_UNAVAILABLE);
            assert.equal(transactions.at(-1).events.at(-1), "rollback");
            await assertNoEvent(socket, CHAT_EVENTS.MESSAGE);
        } finally {
            socket.disconnect();
        }
    });

    it("does not rebroadcast an idempotent retry with the same clientMessageId", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(senderId, "Customer");
        accessibleConversations.add(`${senderId}:161`);
        stubChatDatabase();
        stubMessagePersistence();
        const { socket } = await connectSocket(senderId, "Customer");
        try {
            await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 161 });
            let eventCount = 0;
            socket.on(CHAT_EVENTS.MESSAGE, () => {
                eventCount += 1;
            });
            const payload = {
                conversationId: 161,
                content: "once only",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            };

            const first = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, payload);
            const retry = await emitAck(socket, CHAT_EVENTS.SEND_MESSAGE, payload);

            assert.equal(first.data.created, true);
            assert.equal(retry.success, true);
            assert.equal(retry.data.created, false);
            await new Promise((resolve) => setTimeout(resolve, 40));
            assert.equal(eventCount, 1);
        } finally {
            socket.disconnect();
        }
    });

    it("broadcasts committed REST message and read updates through the same publisher", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const readerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(senderId, "Customer");
        addAccount(readerId, "Employee", 7);
        accessibleConversations.add(`${senderId}:171`);
        accessibleConversations.add(`${readerId}:171`);
        stubChatDatabase();
        stubMessagePersistence();

        const reader = await connectSocket(readerId, "Employee");
        try {
            await emitAck(reader.socket, CHAT_EVENTS.JOIN, { conversationId: 171 });
            let messageEventCount = 0;
            reader.socket.on(CHAT_EVENTS.MESSAGE, () => {
                messageEventCount += 1;
            });
            const messageEvent = nextEvent(reader.socket, CHAT_EVENTS.MESSAGE);
            const restPayload = {
                content: "from REST",
                clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
            };
            const response = await fetch(`${baseUrl}/api/chat/conversations/171/messages`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${accessToken(senderId, "Customer")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(restPayload)
            });
            const messageResponse = await response.json();
            const broadcastMessage = await messageEvent;

            assert.equal(response.status, 201);
            assert.equal(messageResponse.data.message.senderId, senderId);
            assert.deepEqual(broadcastMessage, messageResponse.data.message);
            assert.equal(transactions.at(-1).events.at(-1), "commit");

            const retryResponse = await fetch(`${baseUrl}/api/chat/conversations/171/messages`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${accessToken(senderId, "Customer")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(restPayload)
            });
            const retryData = await retryResponse.json();
            await new Promise((resolve) => setTimeout(resolve, 40));
            assert.equal(retryResponse.status, 200);
            assert.equal(retryData.data.created, false);
            assert.equal(messageEventCount, 1);

            const readEvent = nextEvent(reader.socket, CHAT_EVENTS.READ_UPDATED);
            const readResponse = await fetch(`${baseUrl}/api/chat/conversations/171/read`, {
                method: "PATCH",
                headers: {
                    Authorization: `Bearer ${accessToken(readerId, "Employee")}`
                }
            });
            const readData = await readResponse.json();
            const broadcastRead = await readEvent;

            assert.equal(readResponse.status, 200);
            assert.deepEqual(broadcastRead, {
                conversationId: 171,
                readerId,
                lastReadAt: readData.data.lastReadAt
            });
            assert.equal(transactions.at(-1).events.at(-1), "commit");
        } finally {
            reader.socket.disconnect();
        }
    });

    it("preserves committed REST and Socket results when event publication rejects", async () => {
        const senderId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const readerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(senderId, "Customer");
        addAccount(readerId, "Employee", 7);
        accessibleConversations.add(`${senderId}:172`);
        accessibleConversations.add(`${readerId}:172`);
        stubChatDatabase();
        stubMessagePersistence();

        let messagePublishCalls = 0;
        let readPublishCalls = 0;
        stubs.stub(chatEventPublisher, "publishMessage", async () => {
            messagePublishCalls += 1;
            throw new Error("message publisher unavailable");
        });
        stubs.stub(chatEventPublisher, "publishReadUpdated", async () => {
            readPublishCalls += 1;
            throw new Error("read publisher unavailable");
        });
        stubs.stub(console, "error", () => {});

        const socketSender = await connectSocket(senderId, "Customer");
        const socketReader = await connectSocket(readerId, "Employee");
        try {
            await emitAck(socketSender.socket, CHAT_EVENTS.JOIN, { conversationId: 172 });
            await emitAck(socketReader.socket, CHAT_EVENTS.JOIN, { conversationId: 172 });

            const restMessageResponse = await fetch(`${baseUrl}/api/chat/conversations/172/messages`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${accessToken(senderId, "Customer")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    content: "REST message",
                    clientMessageId: "c52aa39c-f168-48e1-a357-44049ea7c219"
                })
            });
            const restMessage = await restMessageResponse.json();
            assert.equal(restMessageResponse.status, 201);
            assert.equal(restMessage.data.created, true);
            assert.equal(transactions.at(-1).events.at(-1), "commit");

            const socketMessage = await emitAck(socketSender.socket, CHAT_EVENTS.SEND_MESSAGE, {
                conversationId: 172,
                content: "Socket message",
                clientMessageId: "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9"
            });
            assert.equal(socketMessage.success, true);
            assert.equal(socketMessage.data.created, true);
            assert.equal(transactions.at(-1).events.at(-1), "commit");

            const restReadResponse = await fetch(`${baseUrl}/api/chat/conversations/172/read`, {
                method: "PATCH",
                headers: {
                    Authorization: `Bearer ${accessToken(readerId, "Employee")}`
                }
            });
            assert.equal(restReadResponse.status, 200);
            assert.equal(transactions.at(-1).events.at(-1), "commit");

            const socketRead = await emitAck(socketReader.socket, CHAT_EVENTS.MARK_READ, {
                conversationId: 172
            });
            assert.equal(socketRead.success, true);
            assert.equal(transactions.at(-1).events.at(-1), "commit");

            assert.equal(messagePublishCalls, 2);
            assert.equal(readPublishCalls, 2);
        } finally {
            socketSender.socket.disconnect();
            socketReader.socket.disconnect();
        }
    });

    it("marks read through ChatService and broadcasts a committed Socket read receipt", async () => {
        const readerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        const peerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
        addAccount(readerId, "Customer");
        addAccount(peerId, "Employee", 7);
        accessibleConversations.add(`${readerId}:176`);
        accessibleConversations.add(`${peerId}:176`);
        stubChatDatabase();
        stubMessagePersistence();

        const reader = await connectSocket(readerId, "Customer");
        const peer = await connectSocket(peerId, "Employee");
        try {
            await emitAck(reader.socket, CHAT_EVENTS.JOIN, { conversationId: 176 });
            await emitAck(peer.socket, CHAT_EVENTS.JOIN, { conversationId: 176 });
            const readEvent = nextEvent(peer.socket, CHAT_EVENTS.READ_UPDATED);
            const result = await emitAck(reader.socket, CHAT_EVENTS.MARK_READ, {
                conversationId: 176
            });
            const receipt = await readEvent;

            assert.equal(result.success, true);
            assert.equal(result.data.conversationId, 176);
            assert.deepEqual(receipt, {
                conversationId: 176,
                readerId,
                lastReadAt: result.data.lastReadAt
            });
            assert.equal(transactions.at(-1).events.at(-1), "commit");
        } finally {
            reader.socket.disconnect();
            peer.socket.disconnect();
        }
    });

    it("does not publish read receipts when the read-state transaction fails", async () => {
        const readerId = "c52aa39c-f168-48e1-a357-44049ea7c219";
        addAccount(readerId, "Customer");
        accessibleConversations.add(`${readerId}:181`);
        stubChatDatabase();
        stubMessagePersistence({ failRead: true });
        const { socket } = await connectSocket(readerId, "Customer");
        try {
            await emitAck(socket, CHAT_EVENTS.JOIN, { conversationId: 181 });
            const failed = await emitAck(socket, CHAT_EVENTS.MARK_READ, { conversationId: 181 });

            assert.equal(failed.success, false);
            assert.equal(failed.error.code, CHAT_ERROR_CODES.CHAT_UNAVAILABLE);
            assert.equal(transactions.at(-1).events.at(-1), "rollback");
            await assertNoEvent(socket, CHAT_EVENTS.READ_UPDATED);
        } finally {
            socket.disconnect();
        }
    });
});
