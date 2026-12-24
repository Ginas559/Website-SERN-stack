const { verifyAccessToken } = require("../utils/jwt");
const AppError = require("../utils/AppError");
const userModel = require("../models/userModel");

const refreshCookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/api/auth",
};

async function authenticateAccessToken(token) {
    let tokenUser;
    try {
        tokenUser = verifyAccessToken(token);
    } catch {
        throw new AppError("Access token không hợp lệ hoặc đã hết hạn.", 401);
    }

    const currentUser = await userModel.findStatusById(tokenUser.id);
    if (!currentUser) {
        throw new AppError("Tài khoản không tồn tại.", 401);
    }
    if (Number(currentUser.isDelete) === 1) {
        const reason = currentUser.blockReason ? ` ${currentUser.blockReason}.` : "";
        throw new AppError(`Tài khoản của bạn đã bị khóa.${reason}`, 403);
    }
    if (Number(currentUser.isVerified) !== 1) {
        throw new AppError("Vui lòng xác minh email trước khi tiếp tục.", 403, undefined, {
            code: "EMAIL_NOT_VERIFIED"
        });
    }

    return {
        ...tokenUser,
        role: currentUser.role
    };
}

async function protect(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) return next(new AppError("Vui lòng đăng nhập để tiếp tục.", 401));

    try {
        req.user = await authenticateAccessToken(header.slice(7));
    } catch (error) {
        return next(error);
    }
    return next();
}

async function optionalAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) return next();
    try {
        const tokenUser = verifyAccessToken(header.slice(7));
        const currentUser = await userModel.findStatusById(tokenUser.id);
        if (!currentUser || Number(currentUser.isDelete) === 1 || Number(currentUser.isVerified) !== 1) {
            req.user = null;
            return next();
        }
        req.user = {
            ...tokenUser,
            role: currentUser.role
        };
    } catch {
        req.user = null;
    }
    return next();
}

function restrictTo(...roles) {
    return (req, res, next) => roles.includes(req.user.role)
        ? next()
        : next(new AppError("Bạn không có quyền thực hiện thao tác này.", 403));
}

module.exports = { protect, optionalAuth, restrictTo, refreshCookieOptions, authenticateAccessToken };
