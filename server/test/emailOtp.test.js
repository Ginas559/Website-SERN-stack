const assert = require("node:assert/strict");
const test = require("node:test");
const { generateEmailOtp, hashEmailOtp, matchesEmailOtp } = require("../src/utils/emailOtp");

test("email OTPs are six-digit numeric strings", () => {
    for (let index = 0; index < 100; index += 1) {
        assert.match(generateEmailOtp(), /^\d{6}$/);
    }
});

test("OTP hashes are keyed, user-specific, and compared safely", () => {
    const key = "test-only-email-otp-key";
    const otp = "004281";
    const hash = hashEmailOtp("user-1", otp, key);

    assert.equal(hash.length, 32);
    assert.equal(hash.toString("utf8").includes(otp), false);
    assert.equal(matchesEmailOtp(hash, hashEmailOtp("user-1", otp, key)), true);
    assert.equal(matchesEmailOtp(hash, hashEmailOtp("user-2", otp, key)), false);
    assert.equal(matchesEmailOtp(hash, hashEmailOtp("user-1", "004282", key)), false);
    assert.equal(matchesEmailOtp(Buffer.alloc(31), hash), false);
});
