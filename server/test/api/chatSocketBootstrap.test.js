const { after, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { io: createClient } = require("socket.io-client");
const { setupTestEnv } = require("../helpers/testEnv");

process.env.CLIENT_URL = "http://localhost:5173";
setupTestEnv();

const app = require("../../src/app");
const { clientUrl } = require("../../src/config/config");
const createChatSocket = require("../../src/realtime/chatSocket");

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

    it("accepts a Socket.IO handshake from the configured origin", async () => {
        const socket = createClient(baseUrl, {
            extraHeaders: { Origin: clientUrl },
            reconnection: false,
            timeout: 3000
        });

        try {
            await new Promise((resolve, reject) => {
                socket.once("connect", resolve);
                socket.once("connect_error", reject);
            });
            assert.equal(socket.connected, true);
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
