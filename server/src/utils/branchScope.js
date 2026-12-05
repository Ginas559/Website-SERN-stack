const AppError = require("./AppError");

function isGlobalAdmin(user) {
    return Boolean(
        user
        && user.role === "Admin"
        && (user.branch_id === null || user.branch_id === undefined)
    );
}

function parseOptionalBranchId(rawBranchId) {
    if (rawBranchId === undefined || rawBranchId === null || rawBranchId === "") {
        return null;
    }
    const parsed = Number(rawBranchId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new AppError("Mã chi nhánh không hợp lệ.", 400);
    }
    return parsed;
}

function buildBranchScope(user, requestedBranchId = null) {
    if (!user) {
        throw new AppError("Vui lòng đăng nhập để tiếp tục.", 401);
    }

    const parsedRequested = parseOptionalBranchId(requestedBranchId);

    if (user.role === "Admin") {
        if (isGlobalAdmin(user)) {
            return {
                branchId: parsedRequested,
                isGlobalAdmin: true
            };
        }
        const assignedBranchId = Number(user.branch_id);
        if (parsedRequested !== null && parsedRequested !== assignedBranchId) {
            throw new AppError("Bạn không có quyền truy cập dữ liệu của chi nhánh khác.", 403);
        }
        return {
            branchId: assignedBranchId,
            isGlobalAdmin: false
        };
    }

    if (user.role === "Shipper") {
        if (user.branch_id === null || user.branch_id === undefined) {
            throw new AppError("Tài khoản shipper chưa được gán chi nhánh.", 403);
        }
        const assignedBranchId = Number(user.branch_id);
        if (parsedRequested !== null && parsedRequested !== assignedBranchId) {
            throw new AppError("Bạn không có quyền truy cập dữ liệu của chi nhánh khác.", 403);
        }
        return {
            branchId: assignedBranchId,
            isGlobalAdmin: false
        };
    }

    throw new AppError("Bạn không có quyền thực hiện thao tác này.", 403);
}

module.exports = {
    isGlobalAdmin,
    parseOptionalBranchId,
    buildBranchScope
};
