const userService = require("../services/userService");
const authService = require("../services/authService");

async function getProfile(req, res, next) {
    try {
        const user = await userService.getProfile(req.user.id);
        return res.status(200).json({
            status: "success",
            data: user
        });
    } catch (error) {
        next(error);
    }
}

async function updateProfile(req, res, next) {
    try {
        const updatedUser = await userService.updateProfile(req.user.id, req.body, { imageBuffer: req.file?.buffer });
        return res.status(200).json({
            status: "success",
            message: "Cập nhật thông tin cá nhân thành công.",
            data: updatedUser
        });
    } catch (error) {
        next(error);
    }
}

async function getAccountStatus(req, res, next) {
    try {
        const status = await userService.getAccountStatus(req.user.id);
        return res.status(200).json({
            status: "success",
            data: status
        });
    } catch (error) {
        next(error);
    }
}

async function adminGetAll(req, res, next) {
    try {
        const result = await userService.getAdminUsers(req.query);
        return res.status(200).json(result);
    } catch (error) {
        next(error);
    }
}

async function managerGetStaff(req, res, next) {
    try {
        const result = await userService.getManagerStaff(req.user.id, req.query);
        return res.status(200).json(result);
    } catch (error) {
        next(error);
    }
}

async function adminCreateStaff(req, res, next) {
    try {
        const result = await authService.createStaffAccount(req.body, req);
        return res.status(201).json(result);
    } catch (error) {
        next(error);
    }
}

async function adminGetById(req, res, next) {
    try {
        const user = await userService.getAdminUserById(req.params.id);
        return res.status(200).json(user);
    } catch (error) {
        next(error);
    }
}

async function adminChangeStatus(req, res, next) {
    try {
        const user = await userService.changeUserStatus(
            req.params.id,
            { isDelete: req.body.isDelete, blockReason: req.body.blockReason },
            req.user.id,
            req
        );
        return res.status(200).json({
            status: "success",
            message: Number(req.body.isDelete) === 1 ? "Đã chặn người dùng thành công." : "Đã khôi phục người dùng thành công.",
            data: user
        });
    } catch (error) {
        next(error);
    }
}

async function adminBlockUser(req, res, next) {
    try {
        const user = await userService.blockUser(
            req.params.id,
            { blockReason: req.body.blockReason || req.body.reason },
            req.user.id,
            req
        );
        return res.status(200).json({
            status: "success",
            message: "Đã chặn người dùng thành công.",
            data: user
        });
    } catch (error) {
        next(error);
    }
}

async function adminRestoreUser(req, res, next) {
    try {
        const user = await userService.restoreUser(req.params.id, req);
        return res.status(200).json({
            status: "success",
            message: "Đã khôi phục người dùng thành công.",
            data: user
        });
    } catch (error) {
        next(error);
    }
}

async function adminTransferStaff(req, res, next) {
    try {
        const user = await userService.transferStaffBranch(req.params.id, req.body, req.user.id, req);
        return res.status(200).json({ status: "success", message: "Điều chuyển nhân viên thành công.", data: user });
    } catch (error) {
        next(error);
    }
}

async function adminChangeStaffRole(req, res, next) {
    try {
        const user = await userService.changeStaffRole(req.params.id, req.body, req.user.id, req);
        return res.status(200).json({ status: "success", message: "Cập nhật vai trò nhân viên thành công.", data: user });
    } catch (error) {
        next(error);
    }
}

module.exports = {
    getProfile,
    updateProfile,
    getAccountStatus,
    adminGetAll,
    managerGetStaff,
    adminCreateStaff,
    adminGetById,
    adminChangeStatus,
    adminBlockUser,
    adminRestoreUser,
    adminTransferStaff,
    adminChangeStaffRole
};

