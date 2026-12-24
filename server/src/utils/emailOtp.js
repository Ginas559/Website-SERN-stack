const crypto = require("crypto");

const OTP_LENGTH = 6;

function generateEmailOtp() {
    return crypto.randomInt(0, 1000000).toString().padStart(OTP_LENGTH, "0");
}

function hashEmailOtp(userId, otp, key) {
    return crypto.createHmac("sha256", key)
        .update(`sern-email-verification-otp-v1:${userId}:${otp}`)
        .digest();
}

function matchesEmailOtp(storedHash, candidateHash) {
    return Buffer.isBuffer(storedHash)
        && storedHash.length === 32
        && Buffer.isBuffer(candidateHash)
        && candidateHash.length === 32
        && crypto.timingSafeEqual(storedHash, candidateHash);
}

module.exports = { generateEmailOtp, hashEmailOtp, matchesEmailOtp };
