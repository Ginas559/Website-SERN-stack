const { REALTIME_ROLES, assertRealtimeRole } = require("../realtime/shared/realtimePolicy");

const CHAT_ROLES = REALTIME_ROLES;

function assertChatRole(role) {
    assertRealtimeRole(role, "Bạn không có quyền sử dụng Chat.");
}

module.exports = { CHAT_ROLES, assertChatRole };
