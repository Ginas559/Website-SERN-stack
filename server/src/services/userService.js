const userModel = require("../models/userModel");
const branchModel = require("../models/branchModel");
const AppError = require("../utils/AppError");
const { sql, connectDB } = require("../config/connectDB");
const orderAssignmentModel = require("../models/orderAssignmentModel");
const auditLogService = require("./auditLogService");
const { isGlobalAdmin, buildBranchScope } = require("../utils/branchScope");

function userStatusSnapshot(user) {
    if (!user) return null;
    return { id: user.id, isDelete: user.isDelete, blockReason: user.blockReason };
}

function validateProfileUpdate({ fullName, phoneNumber, address, avatar }) {
    if (fullName !== undefined) {
        if (fullName !== null && typeof fullName !== "string") {
            throw new AppError("Họ và tên không hợp lệ.", 400);
        }
        if (typeof fullName === "string" && fullName.trim().length > 100) {
            throw new AppError("Họ và tên không được vượt quá 100 ký tự.", 400);
        }
    }

    if (phoneNumber !== undefined) {
        if (phoneNumber !== null && typeof phoneNumber !== "string") {
            throw new AppError("Số điện thoại không hợp lệ.", 400);
        }
        if (typeof phoneNumber === "string" && phoneNumber.trim()) {
            const cleanPhone = phoneNumber.trim();
            const phoneRegex = /(84|0[3|5|7|8|9])+([0-9]{8})\b/;
            if (!phoneRegex.test(cleanPhone)) {
                throw new AppError("Định dạng số điện thoại không hợp lệ.", 400);
            }
            if (cleanPhone.length > 20) {
                throw new AppError("Số điện thoại không được vượt quá 20 ký tự.", 400);
            }
        }
    }

    if (address !== undefined) {
        if (address !== null && typeof address !== "string") {
            throw new AppError("Địa chỉ không hợp lệ.", 400);
        }
        if (typeof address === "string" && address.trim().length > 255) {
            throw new AppError("Địa chỉ không được vượt quá 255 ký tự.", 400);
        }
    }

    if (avatar !== undefined) {
        if (avatar !== null && typeof avatar !== "string") {
            throw new AppError("Đường dẫn ảnh đại diện không hợp lệ.", 400);
        }
        if (typeof avatar === "string" && avatar.trim().length > 255) {
            throw new AppError("Đường dẫn ảnh đại diện không được vượt quá 255 ký tự.", 400);
        }
    }
}

async function getProfile(userId) {
    if (!userId) {
        throw new AppError("Người dùng không hợp lệ.", 401);
    }

    const user = await userModel.findByIdSafe(userId);
    if (!user) {
        const status = await userModel.findStatusById(userId);
        if (status && status.isDelete === 1) {
            const reason = status.blockReason ? `: ${status.blockReason}` : "";
            throw new AppError(`Tài khoản của bạn đã bị khóa${reason}.`, 403);
        }
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    return {
        ...user,
        branch_id: user.branch_id ?? null,
        branch_code: user.branch_code ?? null,
        branch_name: user.branch_name ?? null,
        isGlobalAdmin: user.role === "Admin" && (user.branch_id === null || user.branch_id === undefined)
    };
}

async function updateProfile(userId, updateData = {}) {
    if (!userId) {
        throw new AppError("Người dùng không hợp lệ.", 401);
    }

    const status = await userModel.findStatusById(userId);
    if (!status) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    if (status.isDelete === 1) {
        const reason = status.blockReason ? `: ${status.blockReason}` : "";
        throw new AppError(`Tài khoản của bạn đã bị khóa${reason}.`, 403);
    }

    validateProfileUpdate(updateData);

    const cleanData = {};
    if (updateData.fullName !== undefined) {
        cleanData.fullName = updateData.fullName ? updateData.fullName.trim() : null;
    }
    if (updateData.phoneNumber !== undefined) {
        cleanData.phoneNumber = updateData.phoneNumber ? updateData.phoneNumber.trim() : null;
    }
    if (updateData.address !== undefined) {
        cleanData.address = updateData.address ? updateData.address.trim() : null;
    }
    if (updateData.avatar !== undefined) {
        cleanData.avatar = updateData.avatar ? updateData.avatar.trim() : null;
    }

    const updated = await userModel.updateProfile(userId, cleanData);
    if (!updated) {
        throw new AppError("Cập nhật thông tin người dùng thất bại.", 400);
    }

    return updated;
}

async function getAccountStatus(userId) {
    if (!userId) {
        throw new AppError("Người dùng không hợp lệ.", 401);
    }

    const status = await userModel.findStatusById(userId);
    if (!status) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    return {
        id: status.id,
        isBlocked: status.isDelete === 1,
        blockReason: status.blockReason || null,
        isVerified: Boolean(status.isVerified),
        isVip: Boolean(status.isVip)
    };
}

async function getAdminUsers(queryParams = {}, actorUser = null) {
    const {
        page = 1,
        limit = 10,
        search,
        isDelete,
        role,
        branchId,
        isVerified,
        isVip,
        sortBy = "createdAt",
        sortOrder = "DESC"
    } = queryParams;

    if (page !== undefined && (!Number.isInteger(Number(page)) || Number(page) < 1)) {
        throw new AppError("Số trang phải là số nguyên lớn hơn 0.", 400);
    }
    if (limit !== undefined && (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100)) {
        throw new AppError("Số lượng mỗi trang phải từ 1 đến 100.", 400);
    }

    const scopedBranchId = actorUser ? buildBranchScope(actorUser, branchId).branchId : null;

    const normalizedRole = role
        ? ({ admin: "Admin", customer: "Customer", shipper: "Shipper" }[String(role).toLowerCase()] || role)
        : role;

    return userModel.findAllForAdmin({
        page,
        limit,
        search,
        isDelete,
        role: normalizedRole,
        branchId: scopedBranchId,
        isVerified,
        isVip,
        sortBy,
        sortOrder
    });
}

async function getAdminUserById(userId, actorUser = null) {
    if (!userId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }
    const user = await userModel.findByIdAdmin(userId);
    if (!user) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }
    if (actorUser && !isGlobalAdmin(actorUser)) {
        const actorBranchId = Number(actorUser.branch_id);
        if (user.branch_id === null || user.branch_id === undefined || Number(user.branch_id) !== actorBranchId) {
            throw new AppError("Bạn không có quyền truy cập người dùng của chi nhánh khác.", 403);
        }
    }
    return {
        ...user,
        branch_id: user.branch_id ?? null,
        branch_code: user.branch_code ?? null,
        branch_name: user.branch_name ?? null,
        isGlobalAdmin: user.role === "Admin" && (user.branch_id === null || user.branch_id === undefined)
    };
}

async function blockUser(targetUserId, { blockReason = null } = {}, adminId, auditRequest = null) {
    if (!targetUserId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }
    if (adminId && String(targetUserId).trim() === String(adminId).trim()) {
        throw new AppError("Không thể tự chặn tài khoản của chính mình.", 400);
    }

    const user = await userModel.findByIdAdmin(targetUserId);
    if (!user) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    if (user.role === "Admin") {
        throw new AppError("Không thể chặn tài khoản Quản trị viên.", 403);
    }

    const cleanReason = blockReason && typeof blockReason === "string" ? blockReason.trim() : null;
    if (cleanReason && cleanReason.length > 255) {
        throw new AppError("Lý do chặn không được vượt quá 255 ký tự.", 400);
    }

    if (user.isDelete === 1) {
        return user;
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let blockedUser;
    try {
        const acceptedAssignment = await orderAssignmentModel.findActiveAcceptedByShipperId(targetUserId, transaction);
        if (acceptedAssignment) {
            throw new AppError("Không thể khóa shipper đang có đơn đã nhận và đang giao. Vui lòng hoàn tất hoặc xử lý đơn trước.", 409);
        }
        blockedUser = await userModel.block(targetUserId, cleanReason, transaction);
        if (!blockedUser) {
            await transaction.rollback();
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng thử lại.", 409);
        }
        await orderAssignmentModel.cancelActiveByShipperId(targetUserId, "Tài khoản shipper đã bị khóa.", transaction);
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "BLOCK_USER",
                entityType: "USER",
                entityId: blockedUser.id,
                beforeData: userStatusSnapshot(user),
                afterData: userStatusSnapshot(blockedUser),
            }, transaction);
        }
        await transaction.commit();
    } catch (error) {
        try { await transaction.rollback(); } catch { void error; }
        throw error;
    }
    if (!blockedUser) {
        throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng thử lại.", 409);
    }

    await userModel.revokeUserRefreshTokens(targetUserId);
    return blockedUser;
}

async function restoreUser(targetUserId, auditRequest = null) {
    if (!targetUserId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }

    const user = await userModel.findByIdAdmin(targetUserId);
    if (!user) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    if (user.isDelete === 0) {
        return user;
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const restoredUser = await userModel.restore(targetUserId, transaction);
        if (!restoredUser) {
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng thử lại.", 409);
        }
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "RESTORE_USER",
                entityType: "USER",
                entityId: restoredUser.id,
                beforeData: userStatusSnapshot(user),
                afterData: userStatusSnapshot(restoredUser),
            }, transaction);
        }
        await transaction.commit();
        return restoredUser;
    } catch (error) {
        await transaction.rollback().catch(() => null);
        throw error;
    }
}

async function changeUserStatus(targetUserId, { isDelete, blockReason = null } = {}, adminId, auditRequest = null) {
    if (Number(isDelete) === 1) {
        return blockUser(targetUserId, { blockReason }, adminId, auditRequest);
    }
    if (Number(isDelete) === 0) {
        return restoreUser(targetUserId, auditRequest);
    }
    throw new AppError("Trạng thái isDelete không hợp lệ.", 400);
}

async function assignUserBranch(targetUserId, branchId, actorUser, auditRequest = null) {
    if (!isGlobalAdmin(actorUser)) {
        throw new AppError("Chỉ Admin tổng mới có quyền phân công chi nhánh cho nhân sự.", 403);
    }
    if (!targetUserId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }
    if (String(targetUserId).trim() === String(actorUser.id).trim()) {
        throw new AppError("Không thể tự thay đổi chi nhánh của chính mình.", 400);
    }

    const targetUser = await userModel.findByIdAdmin(targetUserId);
    if (!targetUser) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }
    if (targetUser.role === "Customer") {
        throw new AppError("Không thể gán chi nhánh cho tài khoản khách hàng.", 400);
    }

    const nextBranchId = branchId === undefined || branchId === null || branchId === "" ? null : Number(branchId);
    if (nextBranchId !== null && (!Number.isInteger(nextBranchId) || nextBranchId <= 0)) {
        throw new AppError("Mã chi nhánh không hợp lệ.", 400);
    }
    if (targetUser.role === "Shipper" && nextBranchId === null) {
        throw new AppError("Tài khoản shipper bắt buộc phải thuộc một chi nhánh.", 400);
    }

    if (nextBranchId !== null) {
        const branch = await branchModel.findById(nextBranchId, { includeDeleted: false });
        if (!branch) {
            throw new AppError("Không tìm thấy chi nhánh.", 404);
        }
        if (!branch.is_active) {
            throw new AppError("Không thể gán nhân sự vào chi nhánh đang ngừng hoạt động.", 400);
        }
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        if (targetUser.role === "Shipper" && Number(targetUser.branch_id) !== nextBranchId) {
            const activeAssignResult = await new sql.Request(transaction)
                .input("shipper_id", sql.Char(36), targetUser.id)
                .query("SELECT TOP 1 1 AS hasActive FROM dbo.order_assignments WHERE shipper_id = @shipper_id AND isActive = 1");
            if (activeAssignResult.recordset.length > 0) {
                throw new AppError("Không thể điều chuyển shipper đang có đơn hàng giao dở.", 409);
            }
        }
        await userModel.updateBranchAssignment(targetUserId, nextBranchId, transaction);
        if (auditRequest) {
            await auditLogService.recordFromRequest(auditRequest, {
                action: "ASSIGN_BRANCH",
                entity: "User",
                entityId: targetUser.id,
                beforeData: { id: targetUser.id, role: targetUser.role, branch_id: targetUser.branch_id ?? null },
                afterData: { id: targetUser.id, role: targetUser.role, branch_id: nextBranchId },
            }, transaction);
        }
        await transaction.commit();
        return userModel.findByIdAdmin(targetUserId);
    } catch (error) {
        await transaction.rollback().catch(() => null);
        throw error;
    }
}

module.exports = {
    getProfile,
    updateProfile,
    getAccountStatus,
    getAdminUsers,
    getAdminUserById,
    blockUser,
    restoreUser,
    changeUserStatus,
    assignUserBranch
};

