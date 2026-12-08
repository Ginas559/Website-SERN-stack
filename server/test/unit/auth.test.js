const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const authService = require("../../src/services/authService");
const userModel = require("../../src/models/userModel");
const emailService = require("../../src/services/emailService");
const branchService = require("../../src/services/branchService");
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

    it("TC-UNIT-AUTH-05: tao staff bang role cho phep, hash password va khoi tao OTP dung luong hien co", async () => {
        const insertedUsers = [];
        const sentOtps = [];
        stubs.stub(branchService, "getPublicBranchById", async (id) => ({ id, is_active: true, isDelete: 0 }));
        stubs.stub(branchService, "adminGetBranchById", async (id) => ({ id, is_active: false, isDelete: 0 }));
        stubs.stub(emailService, "sendEmailVerificationOtp", async (email, otp) => {
            sentOtps.push({ email, otp });
        });
        stubs.stub(userModel, "findByEmail", async () => null);
        stubs.stub(userModel, "findByCccd", async () => null);
        stubs.stub(userModel, "createPendingUserWithEmailOtp", async (data) => {
            insertedUsers.push(data);
            return {
                id: data.id,
                username: data.username,
                full_name: data.fullName,
                email: data.email,
                role: data.role,
                isVerified: 0
            };
        });

        const roles = ["Shipper", "Manager", "Employee"];
        const results = [];
        for (const [index, role] of roles.entries()) {
            results.push(await authService.createStaffAccount({
                fullName: "Nguyen Van A",
                email: `Staff${index}@Example.com`,
                phone: "0900000000",
                address: "Long An",
                cccd: `01234567890${index}`,
                password: "Password123",
                role,
                branchId: 5
            }));
        }

        assert.deepEqual(insertedUsers.map((user) => user.role), roles);
        assert.deepEqual(insertedUsers.map((user) => user.branchId), [5, 5, 5]);
        assert.equal(new Set(insertedUsers.map((user) => user.username)).size, roles.length);
        assert.ok(insertedUsers.every((user) => user.username === `staff_${user.id}`));
        assert.equal(insertedUsers[0].cccd, "012345678900");
        assert.ok(insertedUsers.every((user) => Buffer.isBuffer(user.otpHash) && user.otpHash.length === 32));
        assert.ok(insertedUsers.every((user) => user.expiresAt instanceof Date));
        assert.ok(await bcrypt.compare("Password123", insertedUsers[0].passwordHash));
        assert.notEqual(insertedUsers[0].passwordHash, "Password123");
        assert.deepEqual(sentOtps.map(({ email }) => email), [
            "staff0@example.com",
            "staff1@example.com",
            "staff2@example.com"
        ]);
        assert.ok(sentOtps.every(({ otp }) => /^[0-9]{6}$/.test(otp)));
        assert.equal(results[0].user.role, "Shipper");
        assert.equal(results[1].user.role, "Manager");
        assert.equal(results[2].user.role, "Employee");
        for (const result of results) {
            const response = JSON.stringify(result);
            assert.equal(response.includes("cccd"), false);
            assert.equal(response.includes("password"), false);
            assert.equal(sentOtps.some(({ otp }) => response.includes(otp)), false);
        }
    });

    it("TC-UNIT-AUTH-06: chan email hoac CCCD trung va role khong duoc phep", async () => {
        stubs.stub(branchService, "getPublicBranchById", async (id) => ({ id, is_active: true, isDelete: 0 }));
        stubs.stub(userModel, "findByEmail", async (email) => (
            email === "taken@example.com" ? { id: "existing" } : null
        ));
        stubs.stub(userModel, "findByCccd", async (cccd) => (
            cccd === "012345678901" ? { id: "existing" } : null
        ));
        stubs.stub(userModel, "createPendingUserWithEmailOtp", async () => {
            throw new Error("Should not create a duplicate account");
        });

        const input = {
            fullName: "Nguyen Van A",
            email: "new@example.com",
            phone: "0900000000",
            address: "Long An",
            cccd: "012345678901",
            password: "Password123",
            role: "Employee",
            branchId: 1
        };
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, branchId: undefined }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, branchId: null }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, branchId: "1" }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, email: "taken@example.com" }),
            (error) => error.statusCode === 409 && error.code === "EMAIL_ALREADY_REGISTERED"
        );
        await assert.rejects(
            () => authService.createStaffAccount(input),
            (error) => error.statusCode === 409 && error.code === "CCCD_ALREADY_REGISTERED"
        );
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, role: "Admin", cccd: "112345678901" }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => authService.createStaffAccount({ ...input, cccd: " 12345678901" }),
            (error) => error.statusCode === 400
        );
    });

    it("TC-UNIT-AUTH-08: database unique constraint van chan duplicate phat sinh dong thoi", async () => {
        stubs.stub(branchService, "getPublicBranchById", async (id) => ({ id, is_active: true, isDelete: 0 }));
        let emailLookups = 0;
        stubs.stub(userModel, "findByEmail", async () => {
            emailLookups += 1;
            return emailLookups === 1 ? null : { id: "concurrent-account" };
        });
        stubs.stub(userModel, "findByCccd", async () => null);
        stubs.stub(userModel, "createPendingUserWithEmailOtp", async () => {
            const error = new Error("Unique constraint violation");
            error.number = 2627;
            throw error;
        });

        await assert.rejects(
            () => authService.createStaffAccount({
                fullName: "Nguyen Van A",
                email: "raced@example.com",
                phone: "0900000000",
                address: "Long An",
                cccd: "012345678901",
                password: "Password123",
                role: "Employee",
                branchId: 1
            }),
            (error) => error.statusCode === 409 && error.code === "EMAIL_ALREADY_REGISTERED"
        );
        assert.equal(emailLookups, 2);
    });

    it("TC-UNIT-AUTH-07: tai khoan staff chua xac minh bi chan login, sau xac minh co the login", async () => {
        const passwordHash = await bcrypt.hash("Password123", 4);
        const staff = {
            id: "staff-1",
            username: "staff_staff-1",
            full_name: "Staff User",
            email: "staff@example.com",
            password: passwordHash,
            isDelete: 0,
            isVerified: 0,
            role: "Employee"
        };
        stubs.stub(userModel, "findByEmail", async () => staff);
        stubs.stub(userModel, "runLoginRateLimitAttempt", async (userId, verifyPassword) => ({
            passwordMatches: await verifyPassword(),
            blocked: false
        }));
        stubs.stub(userModel, "findEmailVerificationOtp", async () => ({
            ExpiresAt: new Date(Date.now() + 60_000),
            LockedUntil: null
        }));
        stubs.stub(userModel, "saveRefreshToken", async () => true);

        await assert.rejects(
            () => authService.login({ email: staff.email, password: "Password123" }),
            (error) => error.statusCode === 403 && error.code === "EMAIL_NOT_VERIFIED"
        );

        staff.isVerified = 1;
        const result = await authService.login({ email: staff.email, password: "Password123" });
        assert.equal(result.user.role, "Employee");
        assert.ok(result.accessToken);
        assert.ok(result.refreshToken);
    });
});
