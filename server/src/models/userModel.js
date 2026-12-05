const crypto = require("crypto");
const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");
const { authRateLimits } = require("../config/config");

const insertedSafeColumns = "INSERTED.id, INSERTED.username, INSERTED.email, INSERTED.phone_number, INSERTED.full_name, INSERTED.address, INSERTED.avatar, INSERTED.role, INSERTED.branch_id, INSERTED.isVip, INSERTED.isVerified, INSERTED.createdAt, INSERTED.updatedAt";
const insertedAdminColumns = "INSERTED.id, INSERTED.username, INSERTED.email, INSERTED.phone_number, INSERTED.full_name, INSERTED.[address], INSERTED.avatar, INSERTED.role, INSERTED.branch_id, INSERTED.createdAt, INSERTED.updatedAt, INSERTED.isDelete, INSERTED.blockReason, INSERTED.isVerified, INSERTED.isVip";
const publicColumns = "id, username, email, phone_number, full_name, address, avatar, role, branch_id, createdAt, updatedAt, isDelete, blockReason, isVerified, verificationToken, isVip";
const insertedPublicColumns = "INSERTED.id, INSERTED.username, INSERTED.email, INSERTED.phone_number, INSERTED.full_name, INSERTED.address, INSERTED.avatar, INSERTED.role, INSERTED.branch_id, INSERTED.createdAt, INSERTED.updatedAt, INSERTED.isDelete, INSERTED.blockReason, INSERTED.isVerified, INSERTED.verificationToken, INSERTED.isVip";

async function findByEmail(email, { includeDeleted = false } = {}) {
    const pool = await connectDB();
    const result = await pool.request().input("email", sql.NVarChar(255), email)
        .query(`SELECT TOP 1 u.id, u.username, u.email, u.phone_number, u.full_name, u.address, u.avatar, u.role, u.branch_id, b.code AS branch_code, b.name AS branch_name, u.createdAt, u.updatedAt, u.isDelete, u.blockReason, u.isVerified, u.verificationToken, u.isVip, u.[password]
                FROM dbo.Users u
                LEFT JOIN dbo.branches b ON b.id = u.branch_id
                WHERE u.email = @email ${includeDeleted ? "" : "AND u.isDelete = 0"}
                ORDER BY u.isDelete ASC, u.createdAt DESC`);
    return result.recordset[0] || null;
}

async function findByUsername(username, { includeDeleted = false } = {}) {
    const pool = await connectDB();
    const result = await pool.request().input("username", sql.NVarChar(255), username)
        .query(`SELECT TOP 1 ${publicColumns} FROM dbo.Users
                WHERE username = @username ${includeDeleted ? "" : "AND isDelete = 0"}
                ORDER BY isDelete ASC, createdAt DESC`);
    return result.recordset[0] || null;
}

async function findById(id) {
    const pool = await connectDB();
    const result = await pool.request().input("id", sql.Char(36), id)
        .query(`SELECT TOP 1 u.id, u.username, u.email, u.phone_number, u.full_name, u.address, u.avatar, u.role, u.branch_id, b.code AS branch_code, b.name AS branch_name, u.createdAt, u.updatedAt, u.isDelete, u.blockReason, u.isVerified, u.verificationToken, u.isVip
                FROM dbo.Users u
                LEFT JOIN dbo.branches b ON b.id = u.branch_id
                WHERE u.id = @id`);
    return result.recordset[0] || null;
}

async function findPasswordById(id) {
    const pool = await connectDB();
    const result = await pool.request().input("id", sql.Char(36), id)
        .query("SELECT TOP 1 id, [password] FROM dbo.Users WHERE id = @id AND isDelete = 0");
    return result.recordset[0] || null;
}

async function create({ id, username, fullName, email, phone, address, passwordHash }) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("id", sql.Char(36), id)
        .input("username", sql.NVarChar(255), username)
        .input("fullName", sql.NVarChar(255), fullName)
        .input("email", sql.NVarChar(255), email)
        .input("phone", sql.NVarChar(255), phone)
        .input("address", sql.NVarChar(255), address)
        .input("password", sql.VarChar(255), passwordHash)
        .query(`INSERT INTO dbo.Users (id, username, full_name, email, phone_number, [address], [password]) OUTPUT ${insertedPublicColumns} VALUES (@id, @username, @fullName, @email, @phone, @address, @password)`);
    return result.recordset[0];
}

async function createPendingUserWithEmailOtp({ id, username, fullName, email, phone, address, passwordHash, otpHash, expiresAt }) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const userResult = await new sql.Request(transaction)
            .input("id", sql.Char(36), id)
            .input("username", sql.NVarChar(255), username)
            .input("fullName", sql.NVarChar(255), fullName)
            .input("email", sql.NVarChar(255), email)
            .input("phone", sql.NVarChar(255), phone)
            .input("address", sql.NVarChar(255), address)
            .input("password", sql.VarChar(255), passwordHash)
            .query(`INSERT INTO dbo.Users (id, username, full_name, email, phone_number, [address], [password])
                    OUTPUT ${insertedPublicColumns}
                    VALUES (@id, @username, @fullName, @email, @phone, @address, @password)`);

        await new sql.Request(transaction)
            .input("userId", sql.Char(36), id)
            .input("otpHash", sql.Binary(32), otpHash)
            .input("expiresAt", sql.DateTime2, expiresAt)
            .query(`INSERT INTO dbo.EmailVerificationOtps (UserId, OtpHash, ExpiresAt)
                    VALUES (@userId, @otpHash, @expiresAt)`);

        await transaction.commit();
        return userResult.recordset[0];
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

async function findEmailVerificationOtp(userId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .query(`SELECT OtpHash, ExpiresAt, FailedAttempts, LockedUntil, UsedAt,
                       CASE WHEN ExpiresAt <= SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsExpired,
                       CASE WHEN LockedUntil > SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsLocked
                FROM dbo.EmailVerificationOtps
                WHERE UserId = @userId`);
    return result.recordset[0] || null;
}

async function clearExpiredEmailOtpLock(userId) {
    const pool = await connectDB();
    await pool.request()
        .input("userId", sql.Char(36), userId)
        .query(`UPDATE dbo.EmailVerificationOtps
                SET FailedAttempts = 0, LockedUntil = NULL
                WHERE UserId = @userId
                  AND LockedUntil IS NOT NULL
                  AND LockedUntil <= SYSUTCDATETIME()
                  AND UsedAt IS NULL`);
}

async function expireEmailOtpIfMatches(userId, otpHash) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .input("otpHash", sql.Binary(32), otpHash)
        .query(`UPDATE dbo.EmailVerificationOtps
                SET ExpiresAt = SYSUTCDATETIME()
                WHERE UserId = @userId
                  AND OtpHash = @otpHash
                  AND ExpiresAt > SYSUTCDATETIME()
                  AND UsedAt IS NULL`);
    return result.rowsAffected[0] === 1;
}

async function recordIncorrectEmailOtpAttempt(userId, otpHash) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .input("otpHash", sql.Binary(32), otpHash)
        .query(`UPDATE dbo.EmailVerificationOtps
                SET FailedAttempts = FailedAttempts + 1,
                    LockedUntil = CASE
                        WHEN FailedAttempts >= 4 THEN DATEADD(HOUR, 1, SYSUTCDATETIME())
                        ELSE NULL
                    END
                OUTPUT INSERTED.FailedAttempts, INSERTED.LockedUntil, INSERTED.ExpiresAt
                WHERE UserId = @userId
                  AND OtpHash = @otpHash
                  AND ExpiresAt > SYSUTCDATETIME()
                  AND UsedAt IS NULL
                  AND FailedAttempts < 5
                  AND (LockedUntil IS NULL OR LockedUntil <= SYSUTCDATETIME())`);
    return result.recordset[0] || null;
}

async function replaceExpiredEmailOtp(userId, currentOtpHash, newOtpHash, expiresAt) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .input("currentOtpHash", sql.Binary(32), currentOtpHash)
        .input("newOtpHash", sql.Binary(32), newOtpHash)
        .input("expiresAt", sql.DateTime2, expiresAt)
        .query(`UPDATE otp
                SET OtpHash = @newOtpHash,
                    ExpiresAt = @expiresAt,
                    FailedAttempts = 0,
                    LockedUntil = CASE
                        WHEN LockedUntil > SYSUTCDATETIME() THEN LockedUntil
                        ELSE NULL
                    END,
                    UsedAt = NULL,
                    CreatedAt = SYSUTCDATETIME()
                FROM dbo.EmailVerificationOtps AS otp
                INNER JOIN dbo.Users AS users ON users.id = otp.UserId
                WHERE otp.UserId = @userId
                  AND otp.OtpHash = @currentOtpHash
                  AND otp.ExpiresAt <= SYSUTCDATETIME()
                  AND otp.UsedAt IS NULL
                  AND users.isVerified = 0
                  AND users.isDelete = 0`);
    return result.rowsAffected[0] === 1;
}

async function consumeEmailOtpAndVerifyUser(userId, otpHash) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const consumed = await new sql.Request(transaction)
            .input("userId", sql.Char(36), userId)
            .input("otpHash", sql.Binary(32), otpHash)
            .query(`UPDATE otp
                    SET UsedAt = SYSUTCDATETIME()
                    OUTPUT INSERTED.UserId
                    FROM dbo.EmailVerificationOtps AS otp
                    INNER JOIN dbo.Users AS users ON users.id = otp.UserId
                    WHERE otp.UserId = @userId
                      AND otp.OtpHash = @otpHash
                      AND otp.ExpiresAt > SYSUTCDATETIME()
                      AND otp.UsedAt IS NULL
                      AND (otp.LockedUntil IS NULL OR otp.LockedUntil <= SYSUTCDATETIME())
                      AND users.isVerified = 0
                      AND users.isDelete = 0`);

        if (!consumed.recordset[0]) {
            await transaction.rollback();
            return false;
        }

        const verified = await new sql.Request(transaction)
            .input("userId", sql.Char(36), userId)
            .query(`UPDATE dbo.Users
                    SET isVerified = 1
                    WHERE id = @userId AND isVerified = 0 AND isDelete = 0`);

        if (verified.rowsAffected[0] !== 1) {
            await transaction.rollback();
            return false;
        }

        await transaction.commit();
        return true;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

async function saveRefreshToken(userId, tokenId, expiresAt) {
    const pool = await connectDB();
    await pool.request()    .input("userId", sql.Char(36), userId).input("tokenId", sql.VarChar(36), tokenId)
        .input("expiresAt", sql.DateTime2, expiresAt)
        .query("INSERT INTO dbo.RefreshTokens (UserId, TokenId, ExpiresAt) VALUES (@userId, @tokenId, @expiresAt)");
}

async function rotateRefreshToken(tokenId, newTokenId, expiresAt) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = new sql.Request(transaction);
        const result = await request.input("tokenId", sql.VarChar(36), tokenId)
            .query(`UPDATE refreshToken
                    SET RevokedAt = SYSUTCDATETIME()
                    OUTPUT INSERTED.UserId
                    FROM dbo.RefreshTokens AS refreshToken
                    INNER JOIN dbo.Users AS users ON users.id = refreshToken.UserId
                    WHERE refreshToken.TokenId = @tokenId
                      AND refreshToken.RevokedAt IS NULL
                      AND refreshToken.ExpiresAt > SYSUTCDATETIME()
                      AND users.isVerified = 1`);
        if (!result.recordset[0]) {
            await transaction.rollback();
            return null;
        }
        await new sql.Request(transaction).input("userId", sql.Char(36), result.recordset[0].UserId)
            .input("newTokenId", sql.VarChar(36), newTokenId).input("expiresAt", sql.DateTime2, expiresAt)
            .query("INSERT INTO dbo.RefreshTokens (UserId, TokenId, ExpiresAt) VALUES (@userId, @newTokenId, @expiresAt)");
        await transaction.commit();
        return result.recordset[0].UserId;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

async function revokeRefreshToken(tokenId) {
    const pool = await connectDB();
    await pool.request().input("tokenId", sql.VarChar(36), tokenId)
        .query("UPDATE dbo.RefreshTokens SET RevokedAt = SYSUTCDATETIME() WHERE TokenId = @tokenId AND RevokedAt IS NULL");
}

async function revokeUserRefreshTokens(userId) {
    const pool = await connectDB();
    await pool.request().input("userId", sql.Char(36), userId)
        .query("UPDATE dbo.RefreshTokens SET RevokedAt = SYSUTCDATETIME() WHERE UserId = @userId AND RevokedAt IS NULL");
}

async function saveResetToken(email, tokenHash, expiresAt) {
    const pool = await connectDB();
    const result = await pool.request().input("email", sql.NVarChar(255), email)
        .input("tokenHash", sql.Char(64), tokenHash).input("expiresAt", sql.DateTime2, expiresAt)
        .query("UPDATE dbo.Users SET verificationToken = @tokenHash, resetPasswordExpiresAt = @expiresAt, resetPasswordUsedAt = NULL, updatedAt = SYSUTCDATETIME() OUTPUT INSERTED.id WHERE email = @email AND isDelete = 0");
    return result.recordset[0] || null;
}

async function resetPassword(tokenHash, passwordHash) {
    const pool = await connectDB();
    const result = await pool.request().input("tokenHash", sql.VarChar(255), tokenHash).input("passwordHash", sql.VarChar(255), passwordHash)
        .query(`UPDATE dbo.Users SET [password] = @passwordHash, verificationToken = NULL, resetPasswordExpiresAt = NULL, resetPasswordUsedAt = SYSUTCDATETIME(), updatedAt = SYSUTCDATETIME() OUTPUT ${insertedPublicColumns} WHERE verificationToken = @tokenHash AND resetPasswordExpiresAt > SYSUTCDATETIME() AND resetPasswordUsedAt IS NULL AND isDelete = 0`);
    return result.recordset[0] || null;
}

function hashResetToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

async function consumeRateLimit(scope, identifier, limit, windowMs) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    try {
        const result = await new sql.Request(transaction)
            .input("scope", sql.NVarChar(64), scope)
            .input("identifier", sql.NVarChar(255), identifier)
            .query(`SELECT TOP 1 FailedCount, WindowStartedAt, ExpiresAt
                    FROM dbo.AuthRateLimitCounters WITH (UPDLOCK, HOLDLOCK)
                    WHERE Scope = @scope AND Identifier = @identifier`);

        const now = new Date();
        const current = result.recordset[0] || null;
        let blocked = false;
        let expiresAt;
        let failedCount;

        if (!current || current.ExpiresAt <= now) {
            failedCount = 1;
            const windowStartedAt = now;
            expiresAt = new Date(now.getTime() + windowMs);

            if (current) {
                await new sql.Request(transaction)
                    .input("scope", sql.NVarChar(64), scope)
                    .input("identifier", sql.NVarChar(255), identifier)
                    .input("failedCount", sql.Int, failedCount)
                    .input("windowStartedAt", sql.DateTime2, windowStartedAt)
                    .input("expiresAt", sql.DateTime2, expiresAt)
                    .query(`UPDATE dbo.AuthRateLimitCounters
                            SET FailedCount = @failedCount,
                                WindowStartedAt = @windowStartedAt,
                                ExpiresAt = @expiresAt
                            WHERE Scope = @scope AND Identifier = @identifier`);
            } else {
                await new sql.Request(transaction)
                    .input("scope", sql.NVarChar(64), scope)
                    .input("identifier", sql.NVarChar(255), identifier)
                    .input("failedCount", sql.Int, failedCount)
                    .input("windowStartedAt", sql.DateTime2, windowStartedAt)
                    .input("expiresAt", sql.DateTime2, expiresAt)
                    .query(`INSERT INTO dbo.AuthRateLimitCounters
                            (Scope, Identifier, FailedCount, WindowStartedAt, ExpiresAt)
                            VALUES (@scope, @identifier, @failedCount, @windowStartedAt, @expiresAt)`);
            }
        } else if (Number(current.FailedCount) >= limit) {
            blocked = true;
            failedCount = Number(current.FailedCount);
            expiresAt = current.ExpiresAt;
        } else {
            failedCount = Number(current.FailedCount) + 1;
            expiresAt = current.ExpiresAt;
            await new sql.Request(transaction)
                .input("scope", sql.NVarChar(64), scope)
                .input("identifier", sql.NVarChar(255), identifier)
                .input("failedCount", sql.Int, failedCount)
                .query(`UPDATE dbo.AuthRateLimitCounters
                        SET FailedCount = @failedCount
                        WHERE Scope = @scope AND Identifier = @identifier`);
        }

        await transaction.commit();

        return {
            allowed: !blocked,
            failedCount,
            expiresAt,
            retryAfterSeconds: blocked
                ? Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000))
                : 0
        };
    } catch (error) {
        await transaction.rollback();
        if (error.number === 2601 || error.number === 2627) {
            return consumeRateLimit(scope, identifier, limit, windowMs);
        }
        throw error;
    }
}

async function runLoginRateLimitAttempt(userId, authenticate) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    try {
        const scope = "login-failed";
        const identifier = String(userId);
        const limit = authRateLimits.loginFailedLimit;
        const windowMs = authRateLimits.loginFailedWindowMs;
        const result = await new sql.Request(transaction)
            .input("scope", sql.NVarChar(64), scope)
            .input("identifier", sql.NVarChar(255), identifier)
            .query(`DECLARE @now DATETIME2(7) = SYSUTCDATETIME();
                    SELECT TOP 1 FailedCount, WindowStartedAt, ExpiresAt,
                           CASE WHEN ExpiresAt > @now THEN 1 ELSE 0 END AS IsWindowActive,
                           CASE
                               WHEN ExpiresAt > @now THEN CONVERT(INT,
                                   (DATEDIFF_BIG(NANOSECOND, @now, ExpiresAt) + 999999999) / 1000000000)
                               ELSE 0
                           END AS RetryAfterSeconds
                    FROM dbo.AuthRateLimitCounters WITH (UPDLOCK, HOLDLOCK)
                    WHERE Scope = @scope AND Identifier = @identifier`);

        const current = result.recordset[0] || null;
        if (current && Number(current.IsWindowActive) === 1 && Number(current.FailedCount) >= limit) {
            await transaction.rollback();
            return {
                blocked: true,
                passwordMatches: false,
                retryAfterSeconds: Number(current.RetryAfterSeconds)
            };
        }

        const passwordMatches = await authenticate();

        if (passwordMatches) {
            await new sql.Request(transaction)
                .input("scope", sql.NVarChar(64), scope)
                .input("identifier", sql.NVarChar(255), identifier)
                .query(`DELETE FROM dbo.AuthRateLimitCounters
                        WHERE Scope = @scope AND Identifier = @identifier`);
        } else if (!current) {
            await new sql.Request(transaction)
                .input("scope", sql.NVarChar(64), scope)
                .input("identifier", sql.NVarChar(255), identifier)
                .input("windowMs", sql.Int, windowMs)
                .query(`DECLARE @now DATETIME2(7) = SYSUTCDATETIME();
                        INSERT INTO dbo.AuthRateLimitCounters
                            (Scope, Identifier, FailedCount, WindowStartedAt, ExpiresAt)
                        VALUES
                            (@scope, @identifier, 1, @now, DATEADD(MILLISECOND, @windowMs, @now))`);
        } else {
            await new sql.Request(transaction)
                .input("scope", sql.NVarChar(64), scope)
                .input("identifier", sql.NVarChar(255), identifier)
                .input("windowMs", sql.Int, windowMs)
                .query(`DECLARE @now DATETIME2(7) = SYSUTCDATETIME();
                        UPDATE dbo.AuthRateLimitCounters
                        SET FailedCount = CASE
                                WHEN ExpiresAt <= @now THEN 1
                                ELSE FailedCount + 1
                            END,
                            WindowStartedAt = CASE
                                WHEN ExpiresAt <= @now THEN @now
                                ELSE WindowStartedAt
                            END,
                            ExpiresAt = CASE
                                WHEN ExpiresAt <= @now THEN DATEADD(MILLISECOND, @windowMs, @now)
                                ELSE ExpiresAt
                            END
                        WHERE Scope = @scope AND Identifier = @identifier`);
        }

        await transaction.commit();
        return { blocked: false, passwordMatches, retryAfterSeconds: 0 };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

async function changePassword(userId, currentPasswordHash, passwordHash) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const userResult = await new sql.Request(transaction)
            .input("userId", sql.Char(36), userId)
            .query("SELECT TOP 1 [password] FROM dbo.Users WHERE id = @userId AND isDelete = 0");
        const user = userResult.recordset[0];
        if (!user) {
            await transaction.rollback();
            return null;
        }
        const result = await new sql.Request(transaction)
            .input("userId", sql.Char(36), userId)
            .input("currentPasswordHash", sql.VarChar(255), currentPasswordHash)
            .input("passwordHash", sql.VarChar(255), passwordHash)
            .query("UPDATE dbo.Users SET [password] = @passwordHash, updatedAt = SYSUTCDATETIME() WHERE id = @userId AND [password] = @currentPasswordHash AND isDelete = 0");
        if (!result.rowsAffected[0]) {
            await transaction.rollback();
            return null;
        }
        await new sql.Request(transaction)
            .input("userId", sql.Char(36), userId)
            .query("UPDATE dbo.RefreshTokens SET RevokedAt = SYSUTCDATETIME() WHERE UserId = @userId AND RevokedAt IS NULL");
        await transaction.commit();
        return true;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}


function handleUserWriteError(error) {
    if (error && (error.number === 2601 || error.number === 2627)) {
        throw new AppError("Username hoặc email đã tồn tại trong hệ thống.", 409, error);
    }
    throw error;
}

async function findByIdSafe(id) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("id", sql.Char(36), id)
        .query(`SELECT TOP 1 u.id, u.username, u.email, u.phone_number, u.full_name, u.address, u.avatar, u.role, u.branch_id, b.code AS branch_code, b.name AS branch_name, u.isVip, u.isVerified, u.createdAt, u.updatedAt
                FROM dbo.Users u
                LEFT JOIN dbo.branches b ON b.id = u.branch_id
                WHERE u.id = @id AND u.isDelete = 0`);
    return result.recordset[0] || null;
}

async function findStatusById(id) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("id", sql.Char(36), id)
        .query("SELECT TOP 1 id, isDelete, blockReason, isVerified, isVip, role, branch_id FROM dbo.Users WHERE id = @id");
    return result.recordset[0] || null;
}

async function updateProfile(id, { fullName, phoneNumber, address, avatar } = {}) {
    const pool = await connectDB();
    const req = pool.request().input("id", sql.Char(36), id);
    const updates = ["updatedAt = GETDATE()"];

    if (fullName !== undefined) {
        updates.push("full_name = @fullName");
        req.input("fullName", sql.NVarChar(255), fullName ? String(fullName).trim() : null);
    }
    if (phoneNumber !== undefined) {
        updates.push("phone_number = @phoneNumber");
        req.input("phoneNumber", sql.NVarChar(255), phoneNumber ? String(phoneNumber).trim() : null);
    }
    if (address !== undefined) {
        updates.push("[address] = @address");
        req.input("address", sql.NVarChar(255), address ? String(address).trim() : null);
    }
    if (avatar !== undefined) {
        updates.push("avatar = @avatar");
        req.input("avatar", sql.NVarChar(255), avatar ? String(avatar).trim() : null);
    }

    try {
        const result = await req.query(`UPDATE dbo.Users
                                        SET ${updates.join(", ")}
                                        OUTPUT ${insertedSafeColumns}
                                        WHERE id = @id AND isDelete = 0`);
        return result.recordset[0] || null;
    } catch (error) {
        handleUserWriteError(error);
    }
}

async function findAllForAdmin({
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
} = {}) {
    const pool = await connectDB();
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;

    const whereClauses = [];
    const countReq = pool.request();
    const listReq = pool.request();

    if (isDelete !== null && isDelete !== undefined) {
        whereClauses.push("u.isDelete = @isDelete");
        countReq.input("isDelete", sql.TinyInt, Number(isDelete));
        listReq.input("isDelete", sql.TinyInt, Number(isDelete));
    }

    if (role !== null && role !== undefined) {
        whereClauses.push("u.role = @role");
        countReq.input("role", sql.VarChar(20), String(role));
        listReq.input("role", sql.VarChar(20), String(role));
    }

    if (branchId !== null && branchId !== undefined) {
        whereClauses.push("u.branch_id = @branchId");
        countReq.input("branchId", sql.Int, Number(branchId));
        listReq.input("branchId", sql.Int, Number(branchId));
    }

    if (isVerified !== null && isVerified !== undefined) {
        whereClauses.push("u.isVerified = @isVerified");
        countReq.input("isVerified", sql.TinyInt, Number(isVerified));
        listReq.input("isVerified", sql.TinyInt, Number(isVerified));
    }

    if (isVip !== null && isVip !== undefined) {
        whereClauses.push("u.isVip = @isVip");
        countReq.input("isVip", sql.TinyInt, Number(isVip));
        listReq.input("isVip", sql.TinyInt, Number(isVip));
    }

    if (search && typeof search === "string" && search.trim()) {
        const cleanSearch = `%${search.trim()}%`;
        whereClauses.push("(u.username LIKE @search OR u.email LIKE @search OR u.full_name LIKE @search OR u.phone_number LIKE @search)");
        countReq.input("search", sql.NVarChar(255), cleanSearch);
        listReq.input("search", sql.NVarChar(255), cleanSearch);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const countRes = await countReq.query(`SELECT COUNT(*) AS total FROM dbo.Users u ${whereSql}`);
    const total = countRes.recordset[0].total;

    const allowedSortColumns = {
        createdAt: "u.createdAt",
        updatedAt: "u.updatedAt",
        username: "u.username",
        email: "u.email",
        full_name: "u.full_name",
        phone_number: "u.phone_number"
    };
    const sortColumn = allowedSortColumns[sortBy] || "u.createdAt";
    const direction = String(sortOrder).toUpperCase() === "ASC" ? "ASC" : "DESC";

    listReq.input("offset", sql.Int, offset);
    listReq.input("limit", sql.Int, safeLimit);

    const listRes = await listReq.query(`SELECT u.id, u.username, u.email, u.phone_number, u.full_name, u.[address], u.avatar, u.role, u.branch_id, b.code AS branch_code, b.name AS branch_name, u.createdAt, u.updatedAt, u.isDelete, u.blockReason, u.isVerified, u.isVip
                                         FROM dbo.Users u
                                         LEFT JOIN dbo.branches b ON b.id = u.branch_id
                                         ${whereSql}
                                         ORDER BY ${sortColumn} ${direction}, u.id DESC
                                         OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);

    return {
        users: listRes.recordset,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit) || 1
    };
}

async function findByIdAdmin(id) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("id", sql.Char(36), id)
        .query(`SELECT TOP 1 u.id, u.username, u.email, u.phone_number, u.full_name, u.[address], u.avatar, u.role, u.branch_id, b.code AS branch_code, b.name AS branch_name, u.createdAt, u.updatedAt, u.isDelete, u.blockReason, u.isVerified, u.isVip
                FROM dbo.Users u
                LEFT JOIN dbo.branches b ON b.id = u.branch_id
                WHERE u.id = @id`);
    return result.recordset[0] || null;
}

async function updateBranchAssignment(id, branchId, transaction = null) {
    const executor = transaction || await connectDB();
    const result = await new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("branch_id", sql.Int, branchId)
        .query(`UPDATE dbo.Users
                SET branch_id = @branch_id, updatedAt = GETDATE()
                OUTPUT ${insertedAdminColumns}
                WHERE id = @id`);
    return result.recordset[0] || null;
}

async function block(id, blockReason = null, transaction = null) {
    const executor = transaction || await connectDB();
    const result = await new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("blockReason", sql.NVarChar(255), blockReason ? String(blockReason).trim() : null)
        .query(`UPDATE dbo.Users
                SET isDelete = 1, blockReason = @blockReason, updatedAt = GETDATE()
                OUTPUT ${insertedAdminColumns}
                WHERE id = @id AND isDelete = 0`);
    return result.recordset[0] || null;
}

async function restore(id, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    try {
        const result = await new sql.Request(executor)
            .input("id", sql.Char(36), id)
            .query(`UPDATE dbo.Users
                    SET isDelete = 0, blockReason = NULL, updatedAt = GETDATE()
                    OUTPUT ${insertedAdminColumns}
                    WHERE id = @id AND isDelete = 1`);
        return result.recordset[0] || null;
    } catch (error) {
        handleUserWriteError(error);
    }
}

async function changeStatus(id, { isDelete, blockReason = null } = {}) {
    if (Number(isDelete) === 1) {
        return block(id, blockReason);
    }
    return restore(id);
}

module.exports = {
    findByEmail,
    findByUsername,
    findById,
    findPasswordById,
    create,
    createPendingUserWithEmailOtp,
    findEmailVerificationOtp,
    clearExpiredEmailOtpLock,
    expireEmailOtpIfMatches,
    recordIncorrectEmailOtpAttempt,
    replaceExpiredEmailOtp,
    consumeEmailOtpAndVerifyUser,
    saveRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken,
    revokeUserRefreshTokens,
    saveResetToken,
    resetPassword,
    changePassword,
    hashResetToken,
    findByIdSafe,
    findStatusById,
    consumeRateLimit,
    runLoginRateLimitAttempt,
    updateProfile,
    handleUserWriteError,
    findAllForAdmin,
    findByIdAdmin,
    updateBranchAssignment,
    block,
    restore,
    changeStatus
};
