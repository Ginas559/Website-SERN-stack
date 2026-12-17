const { Server } = require("socket.io");
const { clientUrl } = require("../config/config");

function createChatSocket(httpServer) {
    return new Server(httpServer, {
        cors: {
            origin: clientUrl,
            credentials: true
        },
        allowRequest: (request, callback) => {
            callback(null, request.headers.origin === clientUrl);
        }
    });
}

module.exports = createChatSocket;
