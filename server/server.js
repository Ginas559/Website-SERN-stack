require("dotenv").config();

const http = require("http");
const app = require("./src/app");
const { port } = require("./src/config/config");
const orderService = require("./src/services/orderService");
const createChatSocket = require("./src/realtime/chatSocket");

const server = http.createServer(app);
const io = createChatSocket(server);
let orderInterval;
let shuttingDown = false;

function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(orderInterval);
    io.close((error) => {
        if (error) {
            console.error("Error while shutting down the server:", error);
            process.exitCode = 1;
        }
    });
}

server.on("error", (error) => {
    console.error("HTTP server error:", error);
    process.exitCode = 1;
    shutdown();
});

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

server.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
    orderInterval = setInterval(() => {
        orderService.releaseExpiredVnpayOrders().catch(() => {});
    }, 300000);
});
