const { after, afterEach, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { io: createClient } = require("socket.io-client");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

process.env.CLIENT_URL = "http://localhost:5173";
setupTestEnv();

const app = require("../../src/app");
const { clientUrl } = require("../../src/config/config");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const createChatSocket = require("../../src/realtime/chatSocket");
const stubs = createStubManager();

const httpServer = http.createServer(app);
const io = createChatSocket(httpServer);
let baseUrl;
let socketServerClosed = false;

async function closeSocketServer() {
    if (socketServerClosed) return;
    socketServerClosed = true;
    await new Promise((resolve, reject) => {
        io.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
}

before(async () => {
    httpServer.listen(0, "127.0.0.1");
    await once(httpServer, "listening");
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(closeSocketServer);
afterEach(() => stubs.restoreAll());

function accessToken(user = { id: "socket-user", email: "socket@example.com", role: "Customer" }) {
    return jwtUtils.generateAccessToken(user);
}

function accessTokenWithOptions(user, options) {
    const jwt = require("jsonwebtoken");
    const { accessTokenSecret } = require("../../src/config/config");
    return jwt.sign(user, accessTokenSecret, options);
}

function stubActiveUser(role) {
    stubs.stub(userModel, "findStatusById", async (id) => ({
        id,
        role,
        isDelete: 0,
        isVerified: 1
    }));
}

async function connectWithServerSocket(auth) {
    const socket = connectWithAuth(auth);
    let onServerConnection;
    const serverSocketPromise = new Promise((resolve) => {
        onServerConnection = (serverSocket) => resolve(serverSocket);
        io.once("connection", onServerConnection);
    });

    try {
        await new Promise((resolve, reject) => {
            socket.once("connect", resolve);
            socket.once("connect_error", reject);
        });
        return { socket, serverSocket: await serverSocketPromise };
    } catch (error) {
        if (onServerConnection) io.off("connection", onServerConnection);
        socket.disconnect();
        throw error;
    }
}

function waitForSocketDisconnect(socket, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off("disconnect", handleDisconnect);
            reject(new Error("Socket.IO server did not disconnect the client in time."));
        }, timeoutMs);
        const handleDisconnect = (reason) => {
            clearTimeout(timer);
            resolve(reason);
        };
        socket.once("disconnect", handleDisconnect);
    });
}

function connectWithAuth(auth, extraHeaders = { Origin: clientUrl }) {
    const socket = createClient(baseUrl, {
        extraHeaders,
        auth,
        reconnection: false,
        timeout: 3000
    });
    return socket;
}

async function expectAuthenticationFailure(auth, expectedCode, extraHeaders) {
    const socket = connectWithAuth(auth, extraHeaders);
    try {
        const error = await new Promise((resolve, reject) => {
            socket.once("connect_error", resolve);
            socket.once("connect", () => reject(new Error("Expected Socket.IO authentication to fail.")));
        });
        assert.equal(error.data.code, expectedCode);
    } finally {
        socket.disconnect();
    }
}

async function connectAndGetAuthenticatedUser(auth) {
    const socket = connectWithAuth(auth);
    let onServerConnection;
    try {
        const serverUser = new Promise((resolve) => {
            onServerConnection = (connectedSocket) => resolve(connectedSocket.data.user);
            io.once("connection", onServerConnection);
        });
        await new Promise((resolve, reject) => {
            socket.once("connect", resolve);
            socket.once("connect_error", reject);
        });
        return await serverUser;
    } finally {
        if (onServerConnection) io.off("connection", onServerConnection);
        socket.disconnect();
    }
}

describe("Socket.IO bootstrap", () => {
    it("keeps the Express health endpoint available on the shared HTTP server", async () => {
        const response = await fetch(`${baseUrl}/api/health`);

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { status: "ok" });
    });

    it("returns configured CORS headers for the allowed origin", async () => {
        const response = await fetch(
            `${baseUrl}/socket.io/?EIO=4&transport=polling`,
            {
                method: "OPTIONS",
                headers: {
                    Origin: clientUrl,
                    "Access-Control-Request-Method": "GET"
                }
            }
        );

        assert.equal(response.status, 204);
        assert.equal(response.headers.get("access-control-allow-origin"), clientUrl);
        assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    });

    it("allows polling requests without Origin", async () => {
        const response = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
        const responseBody = await response.text();

        assert.equal(response.status, 200);
        assert.match(responseBody, /^0\{/);
    });

    it("allows polling requests with the configured Origin", async () => {
        const response = await fetch(
            `${baseUrl}/socket.io/?EIO=4&transport=polling`,
            { headers: { Origin: clientUrl } }
        );
        const responseBody = await response.text();

        assert.equal(response.status, 200);
        assert.match(responseBody, /^0\{/);
    });

    for (const role of ["Customer", "Employee", "Manager", "Admin"]) {
        it(`accepts a Socket.IO handshake for ${role}`, async () => {
            stubActiveUser(role);
            const user = await connectAndGetAuthenticatedUser({ token: accessToken({ id: "socket-user", email: "socket@example.com", role }) });

            assert.equal(user.id, "socket-user");
            assert.equal(user.email, "socket@example.com");
            assert.equal(user.role, role);
            assert.ok(Number.isInteger(user.iat));
        });
    }

    it("rejects a handshake without an access token", async () => {
        await expectAuthenticationFailure(undefined, "AUTH_REQUIRED");
    });

    it("still requires an access token when Origin is absent", async () => {
        await expectAuthenticationFailure(undefined, "AUTH_REQUIRED", {});
    });

    it("rejects a malformed or invalid access token", async () => {
        await expectAuthenticationFailure({ token: "not-a-jwt" }, "AUTHENTICATION_FAILED");

        const jwt = require("jsonwebtoken");
        const invalidSignature = jwt.sign(
            { id: "socket-user" },
            "not-the-access-token-secret"
        );
        await expectAuthenticationFailure({ token: invalidSignature }, "AUTHENTICATION_FAILED");
    });

    it("uses the current database role instead of the role claim in the access token", async () => {
        stubActiveUser("Customer");
        const user = await connectAndGetAuthenticatedUser({
            token: accessToken({ id: "socket-user", email: "socket@example.com", role: "Shipper" })
        });

        assert.equal(user.role, "Customer");
    });

    it("rejects a Shipper based on the current database role", async () => {
        stubActiveUser("Shipper");
        await expectAuthenticationFailure(
            { token: accessToken({ id: "socket-user", email: "socket@example.com", role: "Customer" }) },
            "CHAT_ROLE_FORBIDDEN"
        );
    });

    it("rejects an unknown role from the database", async () => {
        stubActiveUser("UnknownRole");
        await expectAuthenticationFailure({ token: accessToken() }, "CHAT_ROLE_FORBIDDEN");
    });

    it("rejects an expired access token", async () => {
        const jwt = require("jsonwebtoken");
        const { accessTokenSecret } = require("../../src/config/config");
        const expiredToken = jwt.sign({ id: "socket-user" }, accessTokenSecret, { expiresIn: -1 });

        await expectAuthenticationFailure({ token: expiredToken }, "AUTHENTICATION_FAILED");
    });

    it("keeps a socket connected before token expiry and disconnects it at expiry", async () => {
        stubActiveUser("Customer");
        const token = accessTokenWithOptions(
            { id: "socket-user", email: "socket@example.com", role: "Customer" },
            { expiresIn: 2 }
        );
        const { socket, serverSocket } = await connectWithServerSocket({ token });

        try {
            assert.equal(socket.connected, true);
            assert.equal(serverSocket.connected, true);
            const disconnected = waitForSocketDisconnect(socket);
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.equal(socket.connected, true);

            await disconnected;
            assert.equal(socket.connected, false);
            assert.equal(serverSocket.connected, false);
        } finally {
            socket.disconnect();
        }
    });

    it("clears the token expiry timer when a socket disconnects early", async () => {
        stubActiveUser("Customer");
        const token = accessTokenWithOptions(
            { id: "socket-user", email: "socket@example.com", role: "Customer" },
            { expiresIn: 2 }
        );
        const { socket, serverSocket } = await connectWithServerSocket({ token });
        let expiryDisconnectCalls = 0;
        const originalDisconnect = serverSocket.disconnect;
        serverSocket.disconnect = function disconnectWithExpiryTracking(force) {
            if (force === true) expiryDisconnectCalls += 1;
            return originalDisconnect.call(this, force);
        };

        try {
            const serverDisconnected = once(serverSocket, "disconnect");
            socket.disconnect();
            await serverDisconnected;

            const remainingMs = serverSocket.data.user.exp * 1000 - Date.now();
            await new Promise((resolve) => setTimeout(resolve, Math.max(0, remainingMs + 100)));
            assert.equal(expiryDisconnectCalls, 0);
        } finally {
            socket.disconnect();
        }
    });

    it("preserves current authentication behavior for tokens without an exp claim", async () => {
        stubActiveUser("Customer");
        const token = accessTokenWithOptions(
            { id: "socket-user", email: "socket@example.com", role: "Customer" },
            {}
        );
        const user = await connectAndGetAuthenticatedUser({ token });

        assert.equal(user.exp, undefined);
    });

    it("rejects an account that no longer exists", async () => {
        stubs.stub(userModel, "findStatusById", async () => null);
        await expectAuthenticationFailure({ token: accessToken() }, "AUTHENTICATION_FAILED");
    });

    it("rejects deleted and unverified accounts", async () => {
        stubs.stub(userModel, "findStatusById", async () => ({
            id: "socket-user",
            role: "Customer",
            isDelete: 1,
            isVerified: 1
        }));
        await expectAuthenticationFailure({ token: accessToken() }, "AUTHENTICATION_FAILED");

        stubs.restoreAll();
        stubs.stub(userModel, "findStatusById", async () => ({
            id: "socket-user",
            role: "Customer",
            isDelete: 0,
            isVerified: 0
        }));
        await expectAuthenticationFailure({ token: accessToken() }, "AUTHENTICATION_FAILED");
    });

    it("does not expose database errors to the Socket.IO client", async () => {
        const token = accessToken();
        const databaseError = new Error("sensitive database connection details");
        stubs.stub(userModel, "findStatusById", async () => { throw databaseError; });
        stubs.stub(console, "error", () => {});

        const socket = connectWithAuth({ token });
        try {
            const error = await new Promise((resolve, reject) => {
                socket.once("connect_error", resolve);
                socket.once("connect", () => reject(new Error("Expected Socket.IO authentication to fail.")));
            });

            assert.equal(error.data.code, "AUTHENTICATION_UNAVAILABLE");
            assert.equal(error.message, "Authentication is temporarily unavailable.");
            assert.equal(error.message.includes(token), false);
            assert.equal(error.message.includes("sensitive database"), false);
        } finally {
            socket.disconnect();
        }
    });

    it("rejects a Socket.IO handshake from an unconfigured origin", async () => {
        const response = await fetch(
            `${baseUrl}/socket.io/?EIO=4&transport=polling`,
            { headers: { Origin: "https://untrusted.example" } }
        );
        const responseBody = await response.text();

        assert.equal(response.status, 403);
        assert.match(responseBody, /Forbidden/i);
    });

    it("closes Socket.IO and its underlying HTTP server once", async () => {
        await closeSocketServer();

        assert.equal(httpServer.listening, false);
    });
});
