const userModel = require("../models/userModel");
const AppError = require("../utils/AppError");

const STAFF_SCOPE_ROLES = new Set(["Manager", "Employee"]);

async function attachStaffBranchScope(req, res, next) {
    try {
        const role = req.user?.role;
        if (role === "Admin") {
            req.scopedBranchId = null;
            return next();
        }
        if (STAFF_SCOPE_ROLES.has(role)) {
            const scope = await userModel.findStaffScope(req.user.id, role, { activeBranchOnly: false });
            if (!scope || !scope.branch_id) {
                throw new AppError("Tài khoản chưa được gán chi nhánh hoạt động.", 403);
            }
            req.scopedBranchId = Number(scope.branch_id);
            return next();
        }
        throw new AppError("Bạn không có quyền thực hiện thao tác này.", 403);
    } catch (error) {
        return next(error);
    }
}

function assertBranchMatch(req, targetBranchId, message = "Bạn không có quyền thao tác trên chi nhánh khác.") {
    if (req.scopedBranchId === null || req.scopedBranchId === undefined) {
        return;
    }
    if (Number(targetBranchId) !== Number(req.scopedBranchId)) {
        throw new AppError(message, 403);
    }
}

module.exports = { attachStaffBranchScope, assertBranchMatch };
