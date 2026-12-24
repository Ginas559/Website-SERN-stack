function setupTestEnv() {
    process.env.NODE_ENV = process.env.NODE_ENV || "test";
    process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || "test-access-secret-key-for-unit-tests";
    process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || "test-refresh-secret-key-for-unit-tests";
    process.env.ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";
    process.env.REFRESH_TOKEN_EXPIRES_IN = process.env.REFRESH_TOKEN_EXPIRES_IN || "7d";
    process.env.VNP_TMN_CODE = process.env.VNP_TMN_CODE || "TESTTMN01";
    process.env.VNP_HASH_SECRET = process.env.VNP_HASH_SECRET || "TESTHASHSECRET1234567890";
    process.env.VNP_URL = process.env.VNP_URL || "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    process.env.VNP_RETURN_URL = process.env.VNP_RETURN_URL || "http://localhost:5173/payment/vnpay-return";
}

function createStubManager() {
    const restores = [];
    return {
        stub(target, methodName, replacement) {
            const original = target[methodName];
            target[methodName] = replacement;
            restores.push(() => {
                target[methodName] = original;
            });
        },
        restoreAll() {
            while (restores.length > 0) {
                const restore = restores.pop();
                restore();
            }
        }
    };
}

module.exports = { setupTestEnv, createStubManager };
