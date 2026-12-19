const AppError = require("../../utils/AppError");

const REALTIME_ROLES = Object.freeze(["Customer", "Employee", "Manager", "Admin"]);

function assertRealtimeRole(role, message = "Bạn không có quyền sử dụng tính năng này.") {
    if (!REALTIME_ROLES.includes(role)) {
        throw new AppError(message, 403);
    }
}

module.exports = { REALTIME_ROLES, assertRealtimeRole };
