const userModel = require("../models/userModel");
const branchModel = require("../models/branchModel");
const AppError = require("../utils/AppError");
const { sql, connectDB } = require("../config/connectDB");
const orderAssignmentModel = require("../models/orderAssignmentModel");
const auditLogService = require("./auditLogService");
const cloudinaryService = require("./cloudinaryService");
const chatEventPublisher = require("../realtime/chatEventPublisher");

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
        if (status && Number(status.isDelete) === 1) {
            const reason = status.blockReason ? `: ${status.blockReason}` : "";
            throw new AppError(`Tài khoản của bạn đã bị khóa${reason}.`, 403);
        }
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    return user;
}

async function updateProfile(userId, updateData = {}, { imageBuffer } = {}) {
    if (!userId) {
        throw new AppError("Người dùng không hợp lệ.", 401);
    }

    const status = await userModel.findStatusById(userId);
    if (!status) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }

    if (Number(status.isDelete) === 1) {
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

    const updated = await cloudinaryService.persistUploadedImage(
        imageBuffer,
        `website/avatars/${userId}`,
        async (uploadedImageUrl) => {
            const result = await userModel.updateProfile(userId, {
                ...cleanData,
                ...(uploadedImageUrl ? { avatar: uploadedImageUrl } : {}),
            });
            if (!result) {
                throw new AppError("Cập nhật thông tin người dùng thất bại.", 400);
            }
            return result;
        }
    );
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
        isBlocked: Number(status.isDelete) === 1,
        blockReason: status.blockReason || null,
        isVerified: Boolean(status.isVerified),
        isVip: Boolean(status.isVip)
    };
}

async function getAdminUsers(queryParams = {}) {
    const {
        page = 1,
        limit = 10,
        search,
        isDelete,
        role,
        isVerified,
        isVip,
        branchId,
        sortBy = "createdAt",
        sortOrder = "DESC"
    } = queryParams;

    if (page !== undefined && (!Number.isInteger(Number(page)) || Number(page) < 1)) {
        throw new AppError("Số trang phải là số nguyên lớn hơn 0.", 400);
    }
    if (limit !== undefined && (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100)) {
        throw new AppError("Số lượng mỗi trang phải từ 1 đến 100.", 400);
    }
    if (branchId !== undefined && (!Number.isSafeInteger(Number(branchId)) || Number(branchId) <= 0)) {
        throw new AppError("ID chi nhánh không hợp lệ.", 400);
    }

    const roleAliasMap = { admin: "Admin", customer: "Customer", manager: "Manager", employee: "Employee", shipper: "Shipper" };
    const normalizedRole = Array.isArray(role)
        ? role.map((item) => roleAliasMap[String(item).toLowerCase()] || item)
        : role
            ? (roleAliasMap[String(role).toLowerCase()] || role)
            : role;

    return userModel.findAllForAdmin({
        page,
        limit,
        search,
        isDelete,
        role: normalizedRole,
        isVerified,
        isVip,
        branchId,
        sortBy,
        sortOrder
    });
}

async function getManagerStaff(managerId, queryParams = {}) {
    if (!managerId) {
        throw new AppError("Người dùng không hợp lệ.", 401);
    }

    const {
        page = 1,
        limit = 10,
        search
    } = queryParams;

    if (!Number.isInteger(Number(page)) || Number(page) < 1 || Number(page) > 2147483647) {
        throw new AppError("Số trang phải là số nguyên lớn hơn 0.", 400);
    }
    if (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100) {
        throw new AppError("Số lượng mỗi trang phải từ 1 đến 100.", 400);
    }
    if (search !== undefined && typeof search !== "string") {
        throw new AppError("Từ khóa tìm kiếm phải là chuỗi.", 400);
    }
    if (typeof search === "string" && search.trim().length > 255) {
        throw new AppError("Từ khóa tìm kiếm không được vượt quá 255 ký tự.", 400);
    }

    const result = await userModel.findAllForManager(managerId, {
        page: Number(page),
        limit: Number(limit),
        search: typeof search === "string" ? search.trim() : undefined
    });
    if (!result) {
        throw new AppError("Tài khoản Manager chưa được gán chi nhánh hợp lệ.", 403);
    }
    return result;
}

async function getAdminUserById(userId) {
    if (!userId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }
    const user = await userModel.findByIdAdmin(userId);
    if (!user) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }
    return user;
}

const INTERNAL_STAFF_ROLES = new Set(["Manager", "Employee", "Shipper"]);

function normalizeReason(reason) {
    const cleanReason = typeof reason === "string" ? reason.trim() : "";
    if (!cleanReason) throw new AppError("Vui lòng nhập lý do thao tác.", 400);
    if (cleanReason.length > 1000) throw new AppError("Lý do không được vượt quá 1000 ký tự.", 400);
    return cleanReason;
}

async function lockBranches(branchIds, transaction) {
    const uniqueIds = [...new Set(branchIds.map(Number))].sort((a, b) => a - b);
    const branches = new Map();
    for (const branchId of uniqueIds) {
        const branch = await branchModel.findByIdForUpdate(branchId, transaction);
        if (!branch) throw new AppError("Không tìm thấy chi nhánh.", 404);
        branches.set(branchId, branch);
    }
    return branches;
}

async function lockStaffUsers(userIds, transaction) {
    const uniqueIds = [...new Set(userIds.filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b));
    const users = new Map();
    for (const userId of uniqueIds) {
        const user = await userModel.findStaffByIdForUpdate(userId, transaction);
        if (!user) throw new AppError("Không tìm thấy tài khoản nhân viên.", 404);
        users.set(userId, user);
    }
    return users;
}

async function transferStaffBranch(targetUserId, options = {}, adminId, auditRequest = null) {
    const snapshot = targetUserId ? await userModel.findByIdAdmin(targetUserId) : null;
    const branchIds = [snapshot?.branch_id, options.branchId]
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
    const lockKeys = [
        ...branchIds.map((id) => `branch:${id}`),
        ...[targetUserId, options.sourceReplacementManagerId, options.destinationManagerId]
            .filter(Boolean)
            .map((id) => `user:${id}`)
    ];
    return chatEventPublisher.withAccessLocks(
        lockKeys,
        () => transferStaffBranchLocked(targetUserId, options, adminId, auditRequest)
    );
}

async function transferStaffBranchLocked(targetUserId, {
    branchId,
    reason,
    sourceReplacementManagerId = null,
    destinationManagerId = null
} = {}, adminId, auditRequest = null) {
    if (!targetUserId || !Number.isSafeInteger(Number(branchId)) || Number(branchId) <= 0) {
        throw new AppError("Nhân viên hoặc chi nhánh đích không hợp lệ.", 400);
    }
    const cleanReason = normalizeReason(reason);
    const targetBranchId = Number(branchId);
    const snapshot = await userModel.findByIdAdmin(targetUserId);
    if (!snapshot) throw new AppError("Không tìm thấy tài khoản nhân viên.", 404);
    if (!INTERNAL_STAFF_ROLES.has(snapshot.role) || Number(snapshot.isDelete) !== 0 || Number(snapshot.isVerified) !== 1) {
        throw new AppError("Chỉ nhân viên nội bộ đang hoạt động và đã xác minh mới được điều chuyển.", 409);
    }
    const sourceBranchId = Number(snapshot.branch_id);
    if (!Number.isSafeInteger(sourceBranchId) || sourceBranchId <= 0) {
        throw new AppError("Nhân viên chưa được gán chi nhánh hợp lệ.", 409);
    }
    if (sourceBranchId === targetBranchId) {
        throw new AppError("Nhân viên đã thuộc chi nhánh được chọn.", 400);
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    const changedSocketUserIds = new Set();
    let transferred;
    await transaction.begin();
    try {
        const branches = await lockBranches([sourceBranchId, targetBranchId], transaction);
        const sourceBranch = branches.get(sourceBranchId);
        const targetBranch = branches.get(targetBranchId);
        if (Number(targetBranch.is_active) !== 1) {
            throw new AppError("Chi nhánh đích phải đang hoạt động.", 409);
        }

        const relatedIds = [targetUserId];
        if (snapshot.role === "Manager") relatedIds.push(sourceReplacementManagerId, destinationManagerId);
        const users = await lockStaffUsers(relatedIds, transaction);
        const movingStaff = users.get(String(targetUserId));
        if (movingStaff.role !== snapshot.role || Number(movingStaff.branch_id) !== sourceBranchId
            || Number(movingStaff.isDelete) !== 0 || Number(movingStaff.isVerified) !== 1) {
            throw new AppError("Thông tin nhân viên đã thay đổi, vui lòng tải lại.", 409);
        }

        let sourceReplacement = null;
        let destinationManager = null;
        if (movingStaff.role === "Shipper") {
            const unfinished = await orderAssignmentModel.findUnfinishedByShipperId(targetUserId, transaction);
            if (unfinished) {
                throw new AppError("Không thể điều chuyển Shipper đang có assignment chưa hoàn thành.", 409, undefined, {
                    code: "SHIPPER_HAS_UNFINISHED_ASSIGNMENT"
                });
            }
        } else if (movingStaff.role === "Manager") {
            if (!destinationManagerId) {
                throw new AppError("Điều chuyển Manager cần xác định Manager hiện tại của chi nhánh đích để thay thế.", 409, undefined, {
                    code: "MANAGER_REPLACEMENT_REQUIRED"
                });
            }
            destinationManager = users.get(String(destinationManagerId));
            if (!destinationManager || destinationManager.id === movingStaff.id
                || destinationManager.role !== "Manager"
                || Number(destinationManager.branch_id) !== targetBranchId
                || Number(destinationManager.isDelete) !== 0
                || Number(destinationManager.isVerified) !== 1) {
                throw new AppError("Manager thay thế tại chi nhánh đích không hợp lệ.", 409);
            }
            if (Number(sourceBranch.is_active) === 1) {
                if (!sourceReplacementManagerId) {
                    throw new AppError("Chi nhánh nguồn đang hoạt động; phải chọn Employee đã xác minh làm Manager thay thế.", 409, undefined, {
                        code: "SOURCE_MANAGER_REPLACEMENT_REQUIRED"
                    });
                }
                sourceReplacement = users.get(String(sourceReplacementManagerId));
                if (!sourceReplacement || sourceReplacement.role !== "Employee"
                    || Number(sourceReplacement.branch_id) !== sourceBranchId
                    || Number(sourceReplacement.isDelete) !== 0
                    || Number(sourceReplacement.isVerified) !== 1) {
                    throw new AppError("Manager thay thế tại chi nhánh nguồn phải là Employee cùng chi nhánh, đang hoạt động và đã xác minh.", 409);
                }
            } else if (sourceReplacementManagerId) {
                sourceReplacement = users.get(String(sourceReplacementManagerId));
                if (!sourceReplacement || sourceReplacement.role !== "Employee"
                    || Number(sourceReplacement.branch_id) !== sourceBranchId
                    || Number(sourceReplacement.isDelete) !== 0 || Number(sourceReplacement.isVerified) !== 1) {
                    throw new AppError("Employee được chọn làm Manager thay thế không hợp lệ.", 409);
                }
            }

            const demotedDestinationManager = await userModel.updateStaffAssignment(destinationManager.id, {
                role: "Employee",
                branchId: targetBranchId
            }, transaction);
            if (demotedDestinationManager) changedSocketUserIds.add(destinationManager.id);
        }

        transferred = await userModel.updateStaffAssignment(targetUserId, {
            role: movingStaff.role,
            branchId: targetBranchId
        }, transaction);
        if (!transferred) throw new AppError("Không thể cập nhật chi nhánh nhân viên.", 409);
        if (movingStaff.role === "Employee" || movingStaff.role === "Manager") {
            changedSocketUserIds.add(targetUserId);
        }
        if (movingStaff.role === "Manager" && sourceReplacement) {
            const promotedSourceReplacement = await userModel.updateStaffAssignment(sourceReplacement.id, {
                role: "Manager",
                branchId: sourceBranchId
            }, transaction);
            if (promotedSourceReplacement) changedSocketUserIds.add(sourceReplacement.id);
        }

        if (movingStaff.role === "Manager") {
            const destinationCount = await branchModel.countVerifiedManagers(targetBranchId, transaction);
            const sourceCount = Number(sourceBranch.is_active) === 1
                ? await branchModel.countVerifiedManagers(sourceBranchId, transaction)
                : null;
            if (destinationCount !== 1 || (sourceCount !== null && sourceCount !== 1)) {
                throw new AppError("Điều chuyển làm mất điều kiện Manager của chi nhánh.", 409);
            }
        }

        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "TRANSFER_STAFF_BRANCH",
                entityType: "USER",
                entityId: targetUserId,
                beforeData: {
                    staffId: targetUserId,
                    role: movingStaff.role,
                    branchId: sourceBranchId,
                    branchCode: sourceBranch.code,
                    reason: cleanReason,
                    sourceReplacementManagerId: sourceReplacement?.id || null,
                    destinationManagerId: destinationManager?.id || null
                },
                afterData: {
                    staffId: targetUserId,
                    role: movingStaff.role,
                    branchId: targetBranchId,
                    branchCode: targetBranch.code,
                    reason: cleanReason,
                    sourceReplacementManagerId: sourceReplacement?.id || null,
                    destinationManagerId: destinationManager?.id || null
                }
            }, transaction);
        }
        await transaction.commit();
    } catch (error) {
        try { await transaction.rollback(); } catch { void error; }
        throw error;
    }
    chatEventPublisher.revokeUserSockets([...changedSocketUserIds]);
    return transferred;
}

async function changeStaffRole(targetUserId, options = {}, adminId, auditRequest = null) {
    const snapshot = targetUserId ? await userModel.findByIdAdmin(targetUserId) : null;
    const branchId = Number(snapshot?.branch_id);
    const lockKeys = [
        ...(Number.isSafeInteger(branchId) && branchId > 0 ? [`branch:${branchId}`] : []),
        ...[targetUserId, options.replacementManagerId]
            .filter(Boolean)
            .map((id) => `user:${id}`)
    ];
    return chatEventPublisher.withAccessLocks(
        lockKeys,
        () => changeStaffRoleLocked(targetUserId, options, adminId, auditRequest)
    );
}

async function changeStaffRoleLocked(targetUserId, { role, replacementManagerId = null, reason } = {}, adminId, auditRequest = null) {
    if (!INTERNAL_STAFF_ROLES.has(role)) throw new AppError("Vai trò nhân viên không hợp lệ.", 400);
    const cleanReason = normalizeReason(reason);
    const snapshot = await userModel.findByIdAdmin(targetUserId);
    if (!snapshot || !INTERNAL_STAFF_ROLES.has(snapshot.role) || Number(snapshot.isDelete) !== 0 || !snapshot.branch_id) {
        throw new AppError("Chỉ có thể đổi vai trò tài khoản nhân viên nội bộ đang hoạt động.", 409);
    }
    if (snapshot.role === role) throw new AppError("Nhân viên đã có vai trò được chọn.", 400);
    const branchId = Number(snapshot.branch_id);
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    const changedSocketUserIds = new Set();
    let updated;
    await transaction.begin();
    try {
        const branches = await lockBranches([branchId], transaction);
        const ids = [targetUserId, replacementManagerId].filter(Boolean);
        const users = await lockStaffUsers(ids, transaction);
        const staff = users.get(String(targetUserId));
        if (staff.role !== snapshot.role || Number(staff.branch_id) !== branchId || Number(staff.isDelete) !== 0) {
            throw new AppError("Nhân viên đã thay đổi, vui lòng tải lại.", 409);
        }
        let replacement = null;
        if (staff.role === "Manager" && Number(branches.get(branchId).is_active) === 1) {
            if (!replacementManagerId) {
                throw new AppError("Không thể hạ quyền Manager cuối cùng của chi nhánh đang hoạt động.", 409, undefined, {
                    code: "BRANCH_MANAGER_REPLACEMENT_REQUIRED"
                });
            }
            replacement = users.get(String(replacementManagerId));
            if (!replacement || replacement.role !== "Employee" || Number(replacement.isDelete) !== 0
                || Number(replacement.isVerified) !== 1 || Number(replacement.branch_id) !== branchId) {
                throw new AppError("Manager thay thế phải là Employee đã xác minh cùng chi nhánh.", 409);
            }
        }
        if (staff.role === "Shipper" && role !== "Shipper") {
            const unfinished = await orderAssignmentModel.findUnfinishedByShipperId(targetUserId, transaction);
            if (unfinished) throw new AppError("Không thể đổi vai trò Shipper đang có assignment chưa hoàn thành.", 409);
        }
        if (role === "Manager") {
            if (Number(branches.get(branchId).is_active) === 1 && Number(staff.isVerified) !== 1) {
                throw new AppError("Manager của chi nhánh đang hoạt động phải xác minh OTP trước.", 409);
            }
            const otherManager = await userModel.findActiveManagerByBranchForUpdate(branchId, transaction, targetUserId);
            if (otherManager) throw new AppError("Chi nhánh đã có một Manager được phân công.", 409, undefined, { code: "BRANCH_MANAGER_EXISTS" });
        }
        updated = await userModel.updateStaffAssignment(targetUserId, { role, branchId }, transaction);
        if (!updated) throw new AppError("Không thể cập nhật vai trò nhân viên.", 409);
        changedSocketUserIds.add(targetUserId);
        if (replacement) {
            const promoted = await userModel.updateStaffAssignment(replacement.id, { role: "Manager", branchId }, transaction);
            if (!promoted) throw new AppError("Không thể phân công Manager thay thế.", 409);
            changedSocketUserIds.add(replacement.id);
        }
        if (Number(branches.get(branchId).is_active) === 1
            && await branchModel.countVerifiedManagers(branchId, transaction) !== 1) {
            throw new AppError("Chi nhánh đang hoạt động phải có đúng một Manager đã xác minh.", 409);
        }
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "CHANGE_STAFF_ROLE",
                entityType: "USER",
                entityId: targetUserId,
                beforeData: { staffId: targetUserId, role: staff.role, branchId, replacementManagerId, reason: cleanReason },
                afterData: { staffId: targetUserId, role, branchId, replacementManagerId, reason: cleanReason }
            }, transaction);
        }
        await transaction.commit();
    } catch (error) {
        try { await transaction.rollback(); } catch { void error; }
        throw error;
    }
    chatEventPublisher.revokeUserSockets([...changedSocketUserIds]);
    return updated;
}

async function blockUser(targetUserId, options = {}, adminId, auditRequest = null) {
    return chatEventPublisher.withUserAccessLocks(
        [targetUserId],
        () => blockUserLocked(targetUserId, options, adminId, auditRequest)
    );
}

async function blockUserLocked(targetUserId, { blockReason = null } = {}, adminId, auditRequest = null) {
    if (!targetUserId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }
    if (adminId && String(targetUserId).trim() === String(adminId).trim()) {
        throw new AppError("Không thể tự chặn tài khoản của chính mình.", 400);
    }

    const snapshot = await userModel.findByIdAdmin(targetUserId);
    if (!snapshot) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }
    if (snapshot.role === "Admin") {
        throw new AppError("Không thể chặn tài khoản Quản trị viên.", 403);
    }

    const cleanReason = blockReason && typeof blockReason === "string" ? blockReason.trim() : null;
    if (cleanReason && cleanReason.length > 255) {
        throw new AppError("Lý do chặn không được vượt quá 255 ký tự.", 400);
    }
    if (Number(snapshot.isDelete) === 1) return snapshot;

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let blockedUser;
    try {
        const branchId = INTERNAL_STAFF_ROLES.has(snapshot.role) ? Number(snapshot.branch_id) : null;
        if (INTERNAL_STAFF_ROLES.has(snapshot.role) && (!Number.isSafeInteger(branchId) || branchId <= 0)) {
            throw new AppError("Nhân viên chưa được gán chi nhánh hợp lệ.", 409);
        }
        let branch = null;
        if (branchId) {
            branch = (await lockBranches([branchId], transaction)).get(branchId);
            if (snapshot.role === "Manager" && Number(branch.is_active) === 1
                && Number(snapshot.isVerified) === 1
                && await branchModel.countVerifiedManagers(branchId, transaction) <= 1) {
                throw new AppError("Không thể khóa Manager cuối cùng đã xác minh của chi nhánh đang hoạt động.", 409, undefined, {
                    code: "ACTIVE_BRANCH_MANAGER_REQUIRED"
                });
            }
        }

        const current = await userModel.findStaffByIdForUpdate(targetUserId, transaction);
        if (!current || Number(current.isDelete) !== 0 || current.role !== snapshot.role
            || (branchId && Number(current.branch_id) !== branchId)) {
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng tải lại.", 409);
        }
        if (current.role === "Shipper") {
            const acceptedAssignment = await orderAssignmentModel.findActiveAcceptedByShipperId(targetUserId, transaction);
            if (acceptedAssignment) {
                throw new AppError("Không thể khóa shipper đang có đơn đã nhận và đang giao. Vui lòng hoàn tất hoặc xử lý đơn trước.", 409);
            }
        }
        blockedUser = await userModel.block(targetUserId, cleanReason, transaction);
        if (!blockedUser) {
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng thử lại.", 409);
        }
        if (current.role === "Shipper") {
            await orderAssignmentModel.cancelActiveByShipperId(targetUserId, "Tài khoản shipper đã bị khóa.", transaction);
        }
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "BLOCK_USER",
                entityType: "USER",
                entityId: blockedUser.id,
                beforeData: userStatusSnapshot(current),
                afterData: userStatusSnapshot(blockedUser),
            }, transaction);
        }
        await transaction.commit();
    } catch (error) {
        try { await transaction.rollback(); } catch { void error; }
        throw error;
    }

    let socketRevocationError = null;
    try {
        chatEventPublisher.revokeUserSockets([targetUserId]);
    } catch (error) {
        socketRevocationError = error;
    }
    try {
        await userModel.revokeUserRefreshTokens(targetUserId);
    } catch (error) {
        if (socketRevocationError) error.cause = socketRevocationError;
        throw error;
    }
    if (socketRevocationError) throw socketRevocationError;
    return blockedUser;
}

async function restoreUser(targetUserId, auditRequest = null) {
    return chatEventPublisher.withUserAccessLock(
        targetUserId,
        () => restoreUserLocked(targetUserId, auditRequest)
    );
}

async function restoreUserLocked(targetUserId, auditRequest = null) {
    if (!targetUserId) {
        throw new AppError("ID người dùng không hợp lệ.", 400);
    }

    const snapshot = await userModel.findByIdAdmin(targetUserId);
    if (!snapshot) {
        throw new AppError("Không tìm thấy thông tin người dùng.", 404);
    }
    if (Number(snapshot.isDelete) === 0) return snapshot;

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    let restoredUser;
    await transaction.begin();
    try {
        const branchId = INTERNAL_STAFF_ROLES.has(snapshot.role) && snapshot.branch_id !== null
            ? Number(snapshot.branch_id)
            : null;
        if (INTERNAL_STAFF_ROLES.has(snapshot.role) && (!Number.isSafeInteger(branchId) || branchId <= 0)) {
            throw new AppError("Nhân viên chưa được gán chi nhánh hợp lệ.", 409);
        }
        let branch = null;
        if (branchId) {
            branch = (await lockBranches([branchId], transaction)).get(branchId);
            if (Number(branch.isDelete) !== 0) {
                throw new AppError("Không thể khôi phục nhân viên vào chi nhánh đã ngừng sử dụng.", 409);
            }
        }
        const current = await userModel.findStaffByIdForUpdate(targetUserId, transaction);
        if (!current || Number(current.isDelete) !== 1 || current.role !== snapshot.role
            || (branchId && Number(current.branch_id) !== branchId)) {
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng tải lại.", 409);
        }
        if (current.role === "Manager" && branch && Number(branch.is_active) === 1
            && Number(current.isVerified) !== 1) {
            throw new AppError("Manager phải xác minh OTP trước khi khôi phục vào chi nhánh đang hoạt động.", 409);
        }
        restoredUser = await userModel.restore(targetUserId, transaction);
        if (!restoredUser) {
            throw new AppError("Trạng thái người dùng đã thay đổi, vui lòng tải lại.", 409);
        }
        if (restoredUser.role === "Manager" && branch && Number(branch.is_active) === 1
            && await branchModel.countVerifiedManagers(branchId, transaction) !== 1) {
            throw new AppError("Chi nhánh đang hoạt động phải có đúng một Manager đã xác minh.", 409);
        }
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "RESTORE_USER",
                entityType: "USER",
                entityId: restoredUser.id,
                beforeData: userStatusSnapshot(current),
                afterData: userStatusSnapshot(restoredUser),
            }, transaction);
        }
        await transaction.commit();
    } catch (error) {
        await transaction.rollback().catch(() => null);
        throw error;
    }

    chatEventPublisher.revokeUserSockets([targetUserId]);
    return restoredUser;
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

module.exports = {
    getProfile,
    updateProfile,
    getAccountStatus,
    getAdminUsers,
    getManagerStaff,
    getAdminUserById,
    blockUser,
    restoreUser,
    changeUserStatus,
    transferStaffBranch,
    changeStaffRole
};

