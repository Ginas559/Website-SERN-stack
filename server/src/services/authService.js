const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const userModel = require("../models/userModel");
const AppError = require("../utils/AppError");
const { generateAccessToken, generateRefreshToken, verifyRefreshToken } = require("../utils/jwt");
const { refreshTokenExpiresIn, refreshTokenSecret, resetTokenExpiresMinutes, authRateLimits } = require("../config/config");
const emailService = require("./emailService");
const branchService = require("./branchService");
const auditLogService = require("./auditLogService");
const { generateEmailOtp, hashEmailOtp, matchesEmailOtp } = require("../utils/emailOtp");

const EMAIL_OTP_LIFETIME_MS = 60 * 60 * 1000;
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const STAFF_ROLES = new Set(["Shipper", "Manager", "Employee"]);

const normalizeEmail = (email) => email.trim().toLowerCase();
const publicUser = (user) => {
    return { id: user.id, username: user.username, fullName: user.full_name, email: user.email, role: user.role };
};

function refreshExpiresAt() {
    return new Date(Date.now() + (refreshTokenExpiresIn.endsWith("d") ? Number.parseInt(refreshTokenExpiresIn, 10) * 86400000 : 604800000));
}

function emailOtpHash(userId, otp) {
    return hashEmailOtp(userId, otp, refreshTokenSecret);
}

function emailOtpExpiresAt() {
    return new Date(Date.now() + EMAIL_OTP_LIFETIME_MS);
}

function createEmailOtp(userId, previousOtpHash) {
    let otp;
    let otpHash;
    do {
        otp = generateEmailOtp();
        otpHash = emailOtpHash(userId, otp);
    } while (previousOtpHash && matchesEmailOtp(previousOtpHash, otpHash));

    return { otp, otpHash, expiresAt: emailOtpExpiresAt() };
}

function emailOtpLockedError(otp, attemptsRemaining) {
    const retryAfterSeconds = Math.max(1, Math.ceil((otp.LockedUntil.getTime() - Date.now()) / 1000));
    const details = {
        ...(attemptsRemaining === undefined ? {} : { attemptsRemaining }),
        lockedUntil: otp.LockedUntil,
        retryAfterSeconds,
        expiresAt: otp.ExpiresAt
    };
    return new AppError("Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng thử lại sau.", 429, undefined, {
        code: "EMAIL_OTP_LOCKED",
        details
    });
}

async function sendEmailOtpOrInvalidateOnFailure({ email, userId, otp, otpHash, accountCreated = false }) {
    try {
        await emailService.sendEmailVerificationOtp(email, otp);
    } catch {
        const otpInvalidated = await userModel.expireEmailOtpIfMatches(userId, otpHash);
        let message;
        if (accountCreated && otpInvalidated) {
            message = "Tài khoản đã được tạo nhưng email OTP chưa gửi được. Bạn có thể yêu cầu gửi mã mới ngay.";
        } else if (accountCreated) {
            message = "Tài khoản đã được tạo nhưng email OTP chưa gửi được. Hãy thử yêu cầu gửi lại mã.";
        } else if (otpInvalidated) {
            message = "Không gửi được email OTP mới. Mã chưa gửi đã được vô hiệu hóa; bạn có thể yêu cầu gửi lại ngay.";
        } else {
            message = "Không gửi được email OTP mới. Hãy thử yêu cầu gửi lại mã.";
        }

        throw new AppError(message, 503, undefined, {
            code: "OTP_EMAIL_DELIVERY_FAILED",
            exposeMessage: true,
            details: {
                ...(accountCreated ? { accountCreated: true } : {}),
                ...(otpInvalidated ? { otpExpired: true } : {})
            }
        });
    }
}

function throwEmailOtpStateError(user, otp) {
    if (Number(user.isVerified) === 1 || otp?.UsedAt) {
        throw new AppError("Email đã được xác minh hoặc mã OTP đã được sử dụng.", 409, undefined, {
            code: "EMAIL_ALREADY_VERIFIED"
        });
    }
    if (!otp) {
        throw new AppError("Không tìm thấy mã OTP đang hoạt động.", 404, undefined, {
            code: "EMAIL_OTP_NOT_FOUND"
        });
    }
    if (Number(otp.IsLocked) === 1) {
        throw emailOtpLockedError(otp);
    }
    if (Number(otp.IsExpired) === 1) {
        throw new AppError("Mã OTP đã hết hạn. Bạn có thể yêu cầu gửi mã mới.", 410, undefined, {
            code: "EMAIL_OTP_EXPIRED",
            details: { expiresAt: otp.ExpiresAt, otpExpired: true }
        });
    }
}

function invalidEmailOtpError(otp) {
    return new AppError("Mã OTP không chính xác.", 400, undefined, {
        code: "EMAIL_OTP_INVALID",
        details: {
            attemptsRemaining: Math.max(0, EMAIL_OTP_MAX_ATTEMPTS - Number(otp.FailedAttempts)),
            expiresAt: otp.ExpiresAt
        }
    });
}

async function issueTokens(user) {
    const tokenId = uuidv4();
    await userModel.saveRefreshToken(user.id, tokenId, refreshExpiresAt());
    return { accessToken: generateAccessToken(user), refreshToken: generateRefreshToken(user, tokenId) };
}

async function register({ username, fullName, email, phone, address, password }) {
    username = username.trim();
    fullName = fullName.trim();
    email = normalizeEmail(email);
    phone = phone.trim();
    address = address.trim();
    if (await userModel.findByUsername(username)) throw new AppError("Username đã được sử dụng.", 409);
    const existingUser = await userModel.findByEmail(email);
    if (existingUser) {
        if (Number(existingUser.isVerified) === 1) {
            throw new AppError("Email đã được đăng ký. Vui lòng đăng nhập.", 409, undefined, {
                code: "EMAIL_ALREADY_REGISTERED"
            });
        }
        throw new AppError("Email đã được sử dụng.", 409);
    }

    const id = uuidv4();
    const { otp, otpHash, expiresAt } = createEmailOtp(id);
    let createdUser;
    try {
        createdUser = await userModel.createPendingUserWithEmailOtp({
            id,
            username,
            fullName,
            email,
            phone,
            address,
            passwordHash: await bcrypt.hash(password, 12),
            otpHash,
            expiresAt,
        });
    } catch (error) {
        if (error.number === 2601 || error.number === 2627) {
            const duplicateEmail = await userModel.findByEmail(email);
            if (Number(duplicateEmail?.isVerified) === 1) {
                throw new AppError("Email đã được đăng ký. Vui lòng đăng nhập.", 409, undefined, {
                    code: "EMAIL_ALREADY_REGISTERED"
                });
            }
            throw new AppError("Username hoặc email đã được sử dụng.", 409);
        }
        throw error;
    }

    await sendEmailOtpOrInvalidateOnFailure({ email, userId: id, otp, otpHash, accountCreated: true });

    return {
        status: "pending_verification",
        message: "Tài khoản đã được tạo. Mã OTP đã được gửi đến email của bạn.",
        user: publicUser(createdUser),
        email,
        expiresAt
    };
}

async function createStaffAccount({ fullName, email, phone, address, cccd, password, role, branchId }, auditRequest = null) {
    if (!STAFF_ROLES.has(role)) {
        throw new AppError("Chỉ được tạo tài khoản Shipper, Manager hoặc Employee.", 400);
    }
    if (!Number.isSafeInteger(branchId) || branchId <= 0 || branchId > 2147483647) {
        throw new AppError("ID chi nhánh không hợp lệ.", 400);
    }
    if (typeof cccd !== "string" || !/^[0-9]{12}$/.test(cccd)) {
        throw new AppError("CCCD phải gồm đúng 12 chữ số.", 400);
    }
    if ([fullName, email, phone, address, password].some((value) => typeof value !== "string" || !value.trim())) {
        throw new AppError("Vui lòng nhập đầy đủ thông tin tài khoản.", 400);
    }

    const branch = role === "Manager"
        ? await branchService.adminGetBranchById(branchId)
        : await branchService.getPublicBranchById(branchId);
    if (role !== "Manager" && Number(branch.is_active) !== 1) {
        throw new AppError("Employee/Shipper chỉ được gán vào chi nhánh đang hoạt động.", 409);
    }

    fullName = fullName.trim();
    email = normalizeEmail(email);
    phone = phone.trim();
    address = address.trim();

    if (await userModel.findByEmail(email, { includeDeleted: true })) {
        throw new AppError("Email đã được sử dụng.", 409, undefined, {
            code: "EMAIL_ALREADY_REGISTERED"
        });
    }
    if (await userModel.findByCccd(cccd)) {
        throw new AppError("CCCD đã được sử dụng.", 409, undefined, {
            code: "CCCD_ALREADY_REGISTERED"
        });
    }

    const id = uuidv4();
    const username = `staff_${id}`;
    const { otp, otpHash, expiresAt } = createEmailOtp(id);
    let createdUser;
    try {
        createdUser = await userModel.createPendingUserWithEmailOtp({
            id,
            username,
            fullName,
            email,
            phone,
            address,
            passwordHash: await bcrypt.hash(password, 12),
            otpHash,
            expiresAt,
            role,
            cccd,
            branchId,
            onCreated: auditRequest ? (createdStaff, transaction) => auditLogService.record(auditRequest, {
                action: "CREATE_STAFF",
                entityType: "USER",
                entityId: createdStaff.id,
                beforeData: null,
                afterData: { id: createdStaff.id, role, branchId, isVerified: false }
            }, transaction) : null
        });
    } catch (error) {
        if (error.number === 2601 || error.number === 2627) {
            const [duplicateEmail, duplicateCccd] = await Promise.all([
                userModel.findByEmail(email, { includeDeleted: true }),
                userModel.findByCccd(cccd)
            ]);
            if (duplicateEmail) {
                throw new AppError("Email đã được sử dụng.", 409, error, {
                    code: "EMAIL_ALREADY_REGISTERED"
                });
            }
            if (duplicateCccd) {
                throw new AppError("CCCD đã được sử dụng.", 409, error, {
                    code: "CCCD_ALREADY_REGISTERED"
                });
            }
            throw new AppError("Không thể tạo username duy nhất. Vui lòng thử lại.", 409, error, {
                code: "USERNAME_GENERATION_CONFLICT"
            });
        }
        throw error;
    }

    await sendEmailOtpOrInvalidateOnFailure({
        email,
        userId: id,
        otp,
        otpHash,
        accountCreated: true
    });

    return {
        status: "pending_verification",
        message: "Tài khoản đã được tạo. Mã OTP đã được gửi đến email của nhân viên.",
        user: publicUser(createdUser),
        email,
        expiresAt
    };
}

async function verifyEmail(email, otpValue) {
    const normalizedEmail = normalizeEmail(email);
    const user = await userModel.findByEmail(normalizedEmail);
    if (!user) {
        throw new AppError("Email hoặc mã OTP không hợp lệ.", 400, undefined, {
            code: "EMAIL_OTP_INVALID"
        });
    }
    if (Number(user.isVerified) === 1) {
        throw new AppError("Email đã được xác minh.", 409, undefined, {
            code: "EMAIL_ALREADY_VERIFIED"
        });
    }

    await userModel.clearExpiredEmailOtpLock(user.id);
    let otp = await userModel.findEmailVerificationOtp(user.id);
    throwEmailOtpStateError(user, otp);

    const candidateHash = emailOtpHash(user.id, otpValue);
    if (!matchesEmailOtp(otp.OtpHash, candidateHash)) {
        const attempt = await userModel.recordIncorrectEmailOtpAttempt(user.id, otp.OtpHash);
        if (attempt) {
            if (Number(attempt.FailedAttempts) >= EMAIL_OTP_MAX_ATTEMPTS) {
                throw emailOtpLockedError(attempt, 0);
            }
            throw invalidEmailOtpError(attempt);
        }

        otp = await userModel.findEmailVerificationOtp(user.id);
        throwEmailOtpStateError(user, otp);
        throw invalidEmailOtpError(otp);
    }

    const verified = await userModel.consumeEmailOtpAndVerifyUser(user.id, otp.OtpHash);
    if (!verified) {
        const latestUser = await userModel.findByEmail(normalizedEmail);
        if (Number(latestUser?.isVerified) === 1) {
            throw new AppError("Email đã được xác minh.", 409, undefined, {
                code: "EMAIL_ALREADY_VERIFIED"
            });
        }
        otp = await userModel.findEmailVerificationOtp(user.id);
        throwEmailOtpStateError(user, otp);
        throw invalidEmailOtpError(otp);
    }

    return { status: "verified", message: "Email đã được xác minh. Bạn có thể đăng nhập." };
}

async function resendEmailOtp(email) {
    const normalizedEmail = normalizeEmail(email);
    const user = await userModel.findByEmail(normalizedEmail);
    if (!user || Number(user.isVerified) === 1) {
        return { message: "Nếu tài khoản cần xác minh tồn tại, hướng dẫn sẽ được gửi khi đủ điều kiện." };
    }

    const currentOtp = await userModel.findEmailVerificationOtp(user.id);
    if (!currentOtp) {
        throw new AppError("Không tìm thấy yêu cầu xác minh đang hoạt động.", 404, undefined, {
            code: "EMAIL_OTP_NOT_FOUND"
        });
    }
    if (currentOtp.UsedAt) {
        throw new AppError("Email đã được xác minh.", 409, undefined, {
            code: "EMAIL_ALREADY_VERIFIED"
        });
    }
    if (Number(currentOtp.IsExpired) !== 1) {
        return {
            status: "otp_active",
            message: "Mã OTP hiện tại vẫn còn hiệu lực. Vui lòng kiểm tra email; không gửi mã mới.",
            expiresAt: currentOtp.ExpiresAt
        };
    }

    const { otp, otpHash, expiresAt } = createEmailOtp(user.id, currentOtp.OtpHash);
    const replaced = await userModel.replaceExpiredEmailOtp(user.id, currentOtp.OtpHash, otpHash, expiresAt);
    if (!replaced) {
        const latestUser = await userModel.findByEmail(normalizedEmail);
        if (Number(latestUser?.isVerified) === 1) {
            return { message: "Email đã được xác minh." };
        }
        const latestOtp = await userModel.findEmailVerificationOtp(user.id);
        if (latestOtp && Number(latestOtp.IsExpired) !== 1) {
            return {
                status: "otp_active",
                message: "Mã OTP hiện tại vẫn còn hiệu lực. Vui lòng kiểm tra email; không gửi mã mới.",
                expiresAt: latestOtp.ExpiresAt
            };
        }
        throw new AppError("Không thể tạo mã OTP mới. Vui lòng thử lại.", 409, undefined, {
            code: "EMAIL_OTP_RESEND_CONFLICT"
        });
    }

    await sendEmailOtpOrInvalidateOnFailure({
        email: normalizedEmail,
        userId: user.id,
        otp,
        otpHash
    });

    return {
        status: "otp_sent",
        message: "Mã OTP mới đã được gửi đến email của bạn.",
        expiresAt
    };
}

async function login({ email, password }) {
    const user = await userModel.findByEmail(normalizeEmail(email), { includeDeleted: true });
    if (!user) {
        throw new AppError("Email hoặc mật khẩu không chính xác.", 401);
    }

    const loginAttempt = await userModel.runLoginRateLimitAttempt(
        user.id,
        () => bcrypt.compare(password, user.password)
    );
    if (loginAttempt.blocked) {
        throw new AppError(
            "Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau.",
            429,
            undefined,
            {
                code: "LOGIN_RATE_LIMITED",
                details: { retryAfterSeconds: loginAttempt.retryAfterSeconds }
            }
        );
    }
    if (!loginAttempt.passwordMatches) {
        throw new AppError("Email hoặc mật khẩu không chính xác.", 401);
    }

    if (user.isDelete) {
        const reasonMsg = user.blockReason ? ` Lý do: ${user.blockReason}.` : "";
        throw new AppError(`Tài khoản của bạn đã bị khóa.${reasonMsg} Vui lòng liên hệ bộ phận hỗ trợ/quản trị viên để được giải quyết.`, 403);
    }
    if (Number(user.isVerified) !== 1) {
        const otp = await userModel.findEmailVerificationOtp(user.id);
        throw new AppError("Vui lòng xác minh email trước khi đăng nhập.", 403, undefined, {
            code: "EMAIL_NOT_VERIFIED",
            details: otp ? { expiresAt: otp.ExpiresAt, lockedUntil: otp.LockedUntil } : undefined
        });
    }
    return { user: publicUser(user), ...(await issueTokens(user)) };
}

async function refresh(refreshToken) {
    if (!refreshToken) throw new AppError("Refresh token không tồn tại.", 401);
    let payload;
    try {
        payload = verifyRefreshToken(refreshToken);
    } catch {
        throw new AppError("Refresh token không hợp lệ hoặc đã hết hạn.", 401);
    }
    const newTokenId = uuidv4();
    const userId = await userModel.rotateRefreshToken(payload.tokenId, newTokenId, refreshExpiresAt());
    if (!userId) throw new AppError("Refresh token đã bị thu hồi.", 401);
    const user = await userModel.findById(userId);
    if (!user) throw new AppError("Tài khoản không tồn tại.", 401);
    if (user.isDelete) throw new AppError("Tài khoản của bạn đã bị khóa. Vui lòng liên hệ bộ phận hỗ trợ/quản trị viên.", 403);
    return { user: publicUser(user), accessToken: generateAccessToken(user), refreshToken: generateRefreshToken(user, newTokenId) };
}

async function logout(refreshToken) {
    if (!refreshToken) return;
    try {
        const payload = verifyRefreshToken(refreshToken);
        await userModel.revokeRefreshToken(payload.tokenId);
    } catch (err) {
        void err;
    }
}

async function requestPasswordReset(email) {
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + resetTokenExpiresMinutes * 60000);
    const normalizedEmail = normalizeEmail(email);
    const rateLimit = await userModel.consumeRateLimit(
        "forgot-password-send",
        normalizedEmail,
        authRateLimits.forgotPasswordLimit,
        authRateLimits.forgotPasswordWindowMs
    );
    if (!rateLimit.allowed) {
        throw new AppError(
            "Bạn đã gửi quá nhiều yêu cầu khôi phục mật khẩu. Vui lòng thử lại sau.",
            429,
            undefined,
            {
                code: "FORGOT_PASSWORD_RATE_LIMITED",
                details: { retryAfterSeconds: rateLimit.retryAfterSeconds }
            }
        );
    }
    const saved = await userModel.saveResetToken(normalizedEmail, userModel.hashResetToken(token), expiresAt);
    if (saved) {
        emailService.sendPasswordResetEmail(normalizedEmail, token).catch(() => {
            console.error("Password reset email delivery failed.");
        });
    }
}

async function resetPassword(token, password) {
    const user = await userModel.resetPassword(userModel.hashResetToken(token), await bcrypt.hash(password, 12));
    if (!user) throw new AppError("Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.", 400);
    await userModel.revokeUserRefreshTokens(user.id);
    return { message: "Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại." };
}

async function changePassword(userId, currentPassword, newPassword) {
    const user = await userModel.findPasswordById(userId);
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
        throw new AppError("Mật khẩu hiện tại không chính xác.", 401);
    }
    const changed = await userModel.changePassword(userId, user.password, await bcrypt.hash(newPassword, 12));
    if (!changed) throw new AppError("Không thể đổi mật khẩu.", 409);
    return { message: "Đổi mật khẩu thành công. Vui lòng đăng nhập lại." };
}

module.exports = { register, createStaffAccount, verifyEmail, resendEmailOtp, login, refresh, logout, requestPasswordReset, resetPassword, changePassword };
