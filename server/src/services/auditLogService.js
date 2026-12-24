const auditLogModel = require("../models/auditLogModel");
const AppError = require("../utils/AppError");

const SENSITIVE_KEYS = new Set([
    "password",
    "passwordhash",
    "password_hash",
    "accesstoken",
    "access_token",
    "refreshtoken",
    "refresh_token",
    "token",
    "otp",
    "verificationtoken",
    "verification_token",
    "resetpasswordtoken",
    "reset_password_token",
]);
const MAX_SNAPSHOT_LENGTH = 20000;

function sanitize(value) {
    if (Array.isArray(value)) return value.map(sanitize);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
        key,
        SENSITIVE_KEYS.has(key.toLowerCase()) ? "[REDACTED]" : sanitize(entry),
    ]));
}

function prepareSnapshot(value) {
    if (value === undefined || value === null) return null;
    const sanitized = sanitize(value);
    const serialized = JSON.stringify(sanitized);
    if (serialized.length > MAX_SNAPSHOT_LENGTH) {
        throw new AppError("Dữ liệu audit log vượt quá kích thước cho phép.", 400);
    }
    return sanitized;
}

function getRequestContext(req) {
    return {
        ipAddress: req.ip || req.socket?.remoteAddress || null,
        userAgent: req.get("user-agent") || null,
    };
}

async function record(req, details, executor = null) {
    const beforeData = prepareSnapshot(details.beforeData);
    const afterData = prepareSnapshot(details.afterData);
    if (beforeData !== null && afterData !== null && JSON.stringify(beforeData) === JSON.stringify(afterData)) {
        return null;
    }
    const context = getRequestContext(req);
    return auditLogModel.create({
        actorUserId: req.user?.id || null,
        ...details,
        beforeData,
        afterData,
        ...context,
    }, executor);
}

async function recordBestEffort(req, details) {
    try {
        return await record(req, details);
    } catch (error) {
        console.error("Audit log recording failed after business mutation.", {
            action: details?.action,
            entityType: details?.entityType,
            entityId: details?.entityId,
            message: error.message,
        });
        return null;
    }
}
function parsePage(value, defaultValue, maxValue) {
    const parsed = value === undefined ? defaultValue : Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxValue) {
        throw new AppError("Giá trị phân trang không hợp lệ.", 400);
    }
    return parsed;
}

async function getAdminAuditLogs(query = {}) {
    const page = parsePage(query.page, 1, 1000000);
    const limit = parsePage(query.limit, 20, 100);
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) {
        throw new AppError("Ngày bắt đầu không được lớn hơn ngày kết thúc.", 400);
    }
    const result = await auditLogModel.findAll({
        page,
        limit,
        actorUserId: query.actorUserId,
        action: query.action,
        entityType: query.entityType,
        entityId: query.entityId,
        from: query.from,
        to: query.to,
    });

    return {
        status: "success",
        data: result.rows,
        pagination: {
            page,
            limit,
            total: result.total,
            totalPages: Math.ceil(result.total / limit),
        },
    };
}

module.exports = { record, recordBestEffort, sanitize, prepareSnapshot, getRequestContext, getAdminAuditLogs };
