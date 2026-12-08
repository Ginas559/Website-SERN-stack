const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { protect, optionalAuth, restrictTo } = require("../../src/middleware/authMiddleware");
const { createRateLimiter } = require("../../src/middleware/rateLimitMiddleware");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

function createMockRes() {
    const headers = {};
    return {
        headers,
        set(k, v) {
            headers[k] = v;
        }
    };
}

describe("Integration: authMiddleware + jwt + rateLimitMiddleware", () => {
    it("TC-INT-AUTH-01: protect + jwt xac thuc token hop le va chan token thieu/bi khoa", async () => {
        const token = jwtUtils.generateAccessToken({ id: "u-1", email: "a@b.com", role: "Customer" });
        stubs.stub(userModel, "findStatusById", async (id) => {
            if (id === "u-1") return { id: "u-1", role: "Admin", isDelete: false, isVerified: true };
            if (id === "u-blocked") return { id: "u-blocked", role: "Customer", isDelete: true, blockReason: "Spam" };
            return null;
        });

        let nextErr = null;
        await protect({ headers: {} }, createMockRes(), (err) => { nextErr = err; });
        assert.equal(nextErr.statusCode, 401);

        nextErr = null;
        const reqOk = { headers: { authorization: `Bearer ${token}` } };
        await protect(reqOk, createMockRes(), (err) => { nextErr = err; });
        assert.equal(nextErr, undefined);
        assert.equal(reqOk.user.role, "Admin");

        const blockedToken = jwtUtils.generateAccessToken({ id: "u-blocked", email: "b@b.com", role: "Customer" });
        nextErr = null;
        await protect({ headers: { authorization: `Bearer ${blockedToken}` } }, createMockRes(), (err) => { nextErr = err; });
        assert.equal(nextErr.statusCode, 403);
    });

    it("TC-INT-AUTH-02: optionalAuth cho phep guest va bo qua token loi", async () => {
        const reqGuest = { headers: {} };
        let called = false;
        await optionalAuth(reqGuest, createMockRes(), () => { called = true; });
        assert.equal(called, true);
        assert.equal(reqGuest.user, undefined);

        const reqBad = { headers: { authorization: "Bearer bad.token" } };
        await optionalAuth(reqBad, createMockRes(), () => {});
        assert.equal(reqBad.user, null);
    });

    it("TC-INT-AUTH-03: restrictTo chan role khong hop le voi 403", () => {
        const guard = restrictTo("Admin", "Shipper");
        let errOut = null;
        guard({ user: { role: "Customer" } }, createMockRes(), (err) => { errOut = err; });
        assert.equal(errOut.statusCode, 403);

        let errPass = null;
        guard({ user: { role: "Admin" } }, createMockRes(), (err) => { errPass = err; });
        assert.equal(errPass, undefined);
    });

    it("TC-INT-AUTH-04: createRateLimiter chan request thu N+1 voi ma 429 va Retry-After", () => {
        const limiter = createRateLimiter({ name: `test-${Date.now()}`, maxRequests: 2, windowMs: 60000 });
        const req = { ip: "10.0.0.99" };
        const res = createMockRes();
        const errors = [];

        limiter(req, res, (e) => errors.push(e));
        limiter(req, res, (e) => errors.push(e));
        limiter(req, res, (e) => errors.push(e));

        assert.equal(errors[0], undefined);
        assert.equal(errors[1], undefined);
        assert.equal(errors[2].statusCode, 429);
        assert.ok(res.headers["Retry-After"]);
    });
});
