const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const authService = require("../../src/services/authService");
const userModel = require("../../src/models/userModel");
const emailService = require("../../src/services/emailService");
const jwtUtils = require("../../src/utils/jwt");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: authService & jwt", () => {
    it("TC-UNIT-AUTH-01: tao va giai ma Access/Refresh JWT token hop le", () => {
        const user = { id: "u-1", email: "user@example.com", role: "Customer" };
        const access = jwtUtils.generateAccessToken(user);
        const refresh = jwtUtils.generateRefreshToken(user, "tok-1");

        const decodedAccess = jwtUtils.verifyAccessToken(access);
        const decodedRefresh = jwtUtils.verifyRefreshToken(refresh);

        assert.equal(decodedAccess.id, "u-1");
        assert.equal(decodedAccess.role, "Customer");
        assert.equal(decodedRefresh.tokenId, "tok-1");
    });

    it("TC-UNIT-AUTH-02: register thanh cong va chan trung username/email", async () => {
        stubs.stub(emailService, "sendEmailVerificationOtp", async () => true);
        stubs.stub(userModel, "findByUsername", async (u) => (u === "taken" ? { id: "1" } : null));
        stubs.stub(userModel, "findByEmail", async (e) => (e === "taken@example.com" ? { id: "2" } : null));
        stubs.stub(userModel, "createPendingUserWithEmailOtp", async (data) => ({ ...data, full_name: data.fullName, role: "Customer", isVerified: 0 }));

        await assert.rejects(
            () => authService.register({
                username: "taken",
                fullName: "Test User",
                email: "ok@example.com",
                phone: "0901234567",
                address: "HCM",
                password: "Password123"
            }),
            /Username đã được sử dụng/
        );

        await assert.rejects(
            () => authService.register({
                username: "fresh",
                fullName: "Test User",
                email: "taken@example.com",
                phone: "0901234567",
                address: "HCM",
                password: "Password123"
            }),
            /Email đã được sử dụng/
        );

        const created = await authService.register({
            username: "fresh",
            fullName: "Nguyen Van A",
            email: " Fresh@Example.com ",
            phone: "0901234567",
            address: "123 Le Loi",
            password: "Password123"
        });
        assert.equal(created.user.email, "fresh@example.com");
        assert.equal(created.user.role, "Customer");
    });

    it("TC-UNIT-AUTH-03: login chan sai mat khau, tai khoan bi khoa va cap token khi hop le", async () => {
        const hash = await bcrypt.hash("Secret123", 4);
        stubs.stub(userModel, "findByEmail", async (email) => {
            if (email === "blocked@example.com") {
                return { id: "u-b", email, password: hash, isDelete: 1, blockReason: "Vi pham", role: "Customer" };
            }
            if (email === "active@example.com") {
                return { id: "u-a", username: "active", full_name: "Active", email, password: hash, isDelete: 0, isVerified: 1, role: "Customer" };
            }
            return null;
        });
        stubs.stub(userModel, "runLoginRateLimitAttempt", async (userId, verifyPassword) => ({ passwordMatches: await verifyPassword(), blocked: false }));
        stubs.stub(userModel, "saveRefreshToken", async () => true);

        await assert.rejects(() => authService.login({ email: "none@example.com", password: "Secret123" }), /không chính xác/);
        await assert.rejects(() => authService.login({ email: "active@example.com", password: "Wrong" }), /không chính xác/);
        await assert.rejects(() => authService.login({ email: "blocked@example.com", password: "Secret123" }), /đã bị khóa/);

        const loginRes = await authService.login({ email: "active@example.com", password: "Secret123" });
        assert.ok(loginRes.accessToken);
        assert.ok(loginRes.refreshToken);
        assert.equal(loginRes.user.id, "u-a");
    });

    it("TC-UNIT-AUTH-04: refresh token rotation va chan token bi thu hoi", async () => {
        const validRefresh = jwtUtils.generateRefreshToken({ id: "u-a" }, "tid-1");
        stubs.stub(userModel, "rotateRefreshToken", async (oldId) => (oldId === "tid-1" ? "u-a" : null));
        stubs.stub(userModel, "findById", async () => ({ id: "u-a", username: "active", full_name: "Active", email: "a@b.com", role: "Customer", isDelete: 0 }));

        await assert.rejects(() => authService.refresh(""), /không tồn tại/);
        await assert.rejects(() => authService.refresh("invalid.jwt.token"), /không hợp lệ/);

        const rotated = await authService.refresh(validRefresh);
        assert.ok(rotated.accessToken);
        assert.ok(rotated.refreshToken);
    });
});
