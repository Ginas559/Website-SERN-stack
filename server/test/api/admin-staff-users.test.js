const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const emailService = require("../../src/services/emailService");
const branchModel = require("../../src/models/branchModel");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

function accessToken(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@example.com`, role });
}

function validPayload(role, suffix = "0") {
    return {
        fullName: "Nguyen Van A",
        email: `staff${suffix}@example.com`,
        phone: "0900000000",
        address: "Long An",
        cccd: `01234567890${suffix}`,
        password: "Password123",
        role,
        branchId: 1
    };
}

describe("API: Admin staff account creation", () => {
    it("TC-API-STAFF-01: chi Admin duoc goi endpoint tao staff", async () => {
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Customer",
            isDelete: 0,
            isVerified: 1
        }));

        const unauthenticated = await request(app)
            .post("/api/admin/users/staff")
            .send(validPayload("Employee"));
        assert.equal(unauthenticated.status, 401);

        const customer = await request(app)
            .post("/api/admin/users/staff")
            .set("Authorization", `Bearer ${accessToken("customer", "Customer")}`)
            .send(validPayload("Employee"));
        assert.equal(customer.status, 403);
    });

    it("TC-API-STAFF-02: Admin tao duoc ba role va response khong chua du lieu bi mat", async () => {
        const insertedUsers = [];
        const sentOtps = [];
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Admin",
            isDelete: 0,
            isVerified: 1
        }));
        stubs.stub(userModel, "findByEmail", async () => null);
        stubs.stub(userModel, "findByCccd", async () => null);
        stubs.stub(branchModel, "findById", async (id) => ({ id, is_active: true, isDelete: 0 }));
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
        stubs.stub(emailService, "sendEmailVerificationOtp", async (email, otp) => {
            sentOtps.push({ email, otp });
        });

        const roles = ["Shipper", "Manager", "Employee"];
        for (const [index, role] of roles.entries()) {
            const payload = validPayload(role, String(index));
            if (role === "Employee") {
                payload.password = `Aa1${"😀".repeat(17)}x`;
                assert.equal(Buffer.byteLength(payload.password, "utf8"), 72);
            }
            const response = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${accessToken(`admin-${index}`, "Admin")}`)
                .send(payload);

            assert.equal(response.status, 201);
            assert.equal(response.body.status, "pending_verification");
            assert.equal(response.body.user.role, role);
            const serialized = JSON.stringify(response.body);
            assert.equal(serialized.includes("cccd"), false);
            assert.equal(serialized.includes("password"), false);
            assert.equal(sentOtps.some(({ otp }) => serialized.includes(otp)), false);
        }

        assert.deepEqual(insertedUsers.map(({ role }) => role), roles);
        assert.deepEqual(insertedUsers.map(({ branchId }) => branchId), [1, 1, 1]);
        assert.equal(sentOtps.length, roles.length);
    });

    it("TC-API-STAFF-03: tu choi role Admin/Customer va payload khong hop le", async () => {
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Admin",
            isDelete: 0,
            isVerified: 1
        }));
        stubs.stub(branchModel, "findById", async (id) => ({ id, is_active: true, isDelete: 0 }));
        const token = accessToken("admin", "Admin");

        for (const role of ["Admin", "Customer", "Other"]) {
            const response = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${token}`)
                .send(validPayload(role));
            assert.equal(response.status, 400);
        }

        const invalidCccd = await request(app)
            .post("/api/admin/users/staff")
            .set("Authorization", `Bearer ${token}`)
            .send({ ...validPayload("Employee"), cccd: "01234567890x" });
        assert.equal(invalidCccd.status, 400);

        const overLimitPassword = `Aa1${"😀".repeat(18)}`;
        assert.ok(Buffer.byteLength(overLimitPassword, "utf8") > 72);
        const overLimit = await request(app)
            .post("/api/admin/users/staff")
            .set("Authorization", `Bearer ${token}`)
            .send({ ...validPayload("Employee"), password: overLimitPassword });
        assert.equal(overLimit.status, 400);
        assert.ok(overLimit.body.errors.some(({ message }) => message.includes("72 byte UTF-8")));

        for (const field of ["fullName", "email", "phone", "address", "cccd", "password", "role"]) {
            for (const value of [[], {}]) {
                const response = await request(app)
                    .post("/api/admin/users/staff")
                    .set("Authorization", `Bearer ${token}`)
                    .send({ ...validPayload("Employee"), [field]: value });
                assert.equal(response.status, 400, `${field} should reject ${Array.isArray(value) ? "array" : "object"}`);
            }
        }

        for (const password of ["Aa1sho", "password123", "PASSWORD123", "PasswordABC"]) {
            const response = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${token}`)
                .send({ ...validPayload("Employee"), password });
            assert.equal(response.status, 400);
        }

        const missingFields = await request(app)
            .post("/api/admin/users/staff")
            .set("Authorization", `Bearer ${token}`)
            .send({ role: "Employee" });
        assert.equal(missingFields.status, 400);
    });

    it("rejects missing, null, malformed, nonexistent, inactive, and deleted branches", async () => {
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Admin",
            isDelete: 0,
            isVerified: 1
        }));
        const token = accessToken("admin", "Admin");
        const missingBranchPayload = validPayload("Employee");
        delete missingBranchPayload.branchId;

        for (const payload of [
            missingBranchPayload,
            { ...validPayload("Employee"), branchId: null },
            { ...validPayload("Employee"), branchId: "1.5" },
            { ...validPayload("Employee"), branchId: 0 },
            { ...validPayload("Employee"), branchId: "not-an-id" },
            { ...validPayload("Employee"), branchId: [1] },
            { ...validPayload("Employee"), branchId: { id: 1 } },
            { ...validPayload("Employee"), branchId: 2147483648 }
        ]) {
            const response = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${token}`)
                .send(payload);
            assert.equal(response.status, 400);
        }

        stubs.stub(branchModel, "findById", async (id, options) => {
            assert.deepEqual(options, { includeDeleted: false });
            if (id === 2) {
                return { id, is_active: false, isDelete: 0 };
            }
            return null;
        });

        for (const branchId of [999, 2, 3]) {
            const response = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${token}`)
                .send({ ...validPayload("Employee"), branchId });
            assert.equal(response.status, 404);
        }
    });
});
