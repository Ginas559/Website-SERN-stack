const dotenv = require("dotenv");

dotenv.config();

if (!process.env.ACCESS_TOKEN_SECRET || !process.env.REFRESH_TOKEN_SECRET) {
    throw new Error("ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET are required.");
}

const pythonAiServiceTimeoutMs = Number(process.env.PYTHON_AI_SERVICE_TIMEOUT_MS || 20000);
if (!Number.isSafeInteger(pythonAiServiceTimeoutMs) || pythonAiServiceTimeoutMs <= 0) {
    throw new Error("PYTHON_AI_SERVICE_TIMEOUT_MS must be a positive integer.");
}

// A full reconcile embeds every changed document, so it needs far longer than
// the single-document budget used by search and live updates.
const pythonAiIndexSyncTimeoutMs = Number(process.env.AI_INDEX_SYNC_TIMEOUT_MS || 300000);
if (!Number.isSafeInteger(pythonAiIndexSyncTimeoutMs) || pythonAiIndexSyncTimeoutMs <= 0) {
    throw new Error("AI_INDEX_SYNC_TIMEOUT_MS must be a positive integer.");
}

// Behind Nginx every socket peer is 127.0.0.1, so rate limiters keyed on
// req.ip would collapse all clients onto one bucket unless Express trusts the
// X-Forwarded-For header. Trust is opt-in and hop-counted: trusting more hops
// than there are proxies lets a client spoof its own IP, so off-proxy runs
// (dev/test) stay false and cannot be forged.
function parseTrustProxy(value, isProduction) {
    const raw = value === undefined ? "" : String(value).trim().toLowerCase();
    if (raw === "") {
        return isProduction ? 1 : false;
    }
    if (raw === "false" || raw === "0") {
        return false;
    }
    if (raw === "true") {
        return 1;
    }
    const hops = Number(raw);
    if (Number.isInteger(hops) && hops > 0) {
        return hops;
    }
    throw new Error("TRUST_PROXY must be a positive hop count, 'true', or 'false'.");
}

const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, process.env.NODE_ENV === "production");

module.exports = {
    port: Number(process.env.PORT || 3000),
    trustProxy,
    parseTrustProxy,
    clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
    pythonAiServiceUrl: process.env.PYTHON_AI_SERVICE_URL || "http://127.0.0.1:8001",
    pythonAiServiceTimeoutMs,
    pythonAiIndexSyncTimeoutMs,
    pythonAiServiceToken: process.env.AI_INTERNAL_TOKEN || "",
    aiIndexSyncEnabled: process.env.AI_INDEX_SYNC_ENABLED === "true",
    cloudinaryUrl: process.env.CLOUDINARY_URL || "",
    accessTokenSecret: process.env.ACCESS_TOKEN_SECRET,
    refreshTokenSecret: process.env.REFRESH_TOKEN_SECRET,
    accessTokenExpiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m",
    refreshTokenExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
    resetTokenExpiresMinutes: Number(process.env.RESET_TOKEN_EXPIRES_MINUTES || 30),
    authRateLimits: {
        loginFailedLimit: 5,
        loginFailedWindowMs: 15 * 60 * 1000,
        changePasswordLimit: 5,
        changePasswordWindowMs: 15 * 60 * 1000,
        forgotPasswordLimit: 5,
        forgotPasswordWindowMs: 60 * 60 * 1000,
    },
    smtp: {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        user: process.env.SMTP_USER,
        password: process.env.SMTP_PASSWORD,
        from: process.env.SMTP_FROM,
    },
    vnpay: {
        tmnCode: process.env.VNP_TMN_CODE || "",
        hashSecret: process.env.VNP_HASH_SECRET || "",
        url: process.env.VNP_URL || "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
        returnUrl: process.env.VNP_RETURN_URL || "http://localhost:5173/payment/vnpay-return",
    },
};
