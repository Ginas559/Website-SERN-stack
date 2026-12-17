const AppError = require("../utils/AppError");

const CHAT_ROLES = Object.freeze(["Customer", "Employee", "Manager", "Admin"]);

function assertChatRole(role) {
    if (!CHAT_ROLES.includes(role)) {
        throw new AppError("Bạn không có quyền sử dụng Chat.", 403);
    }
}

module.exports = { CHAT_ROLES, assertChatRole };
