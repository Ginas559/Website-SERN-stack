const dotenv = require("dotenv");

dotenv.config();

if (!process.env.ACCESS_TOKEN_SECRET || !process.env.REFRESH_TOKEN_SECRET) {
    throw new Error("ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET are required.");
}

module.exports = {
    port: Number(process.env.PORT || 3000),
    clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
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
