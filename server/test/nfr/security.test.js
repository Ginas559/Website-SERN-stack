const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const paymentService = require("../../src/services/paymentService");
const userModel = require("../../src/models/userModel");
const orderService = require("../../src/services/orderService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("NFR Security: Auth, RBAC, Payload Limit & Integrity", () => {
    it("TC-NFR-SEC-01: chan JWT token bi sua doi payload/signature", async () => {
        const token = jwtUtils.generateAccessToken({ id: "u-1", email: "user@test.com", role: "Customer" });
        const parts = token.split(".");
        const tamperedPayload = Buffer.from(JSON.stringify({ id: "u-1", role: "Admin" })).toString("base64url");
        const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

        const res = await request(app)
            .get("/api/cart")
            .set("Authorization", `Bearer ${tamperedToken}`);
        assert.equal(res.status, 401);
    });

    it("TC-NFR-SEC-02: chan leo thang dac quyen khi Customer truy cap route Admin", async () => {
        const customerToken = jwtUtils.generateAccessToken({ id: "u-c", email: "c@test.com", role: "Customer" });
        stubs.stub(userModel, "findStatusById", async () => ({ id: "u-c", role: "Customer", isDelete: 0 }));

        const res = await request(app)
            .get("/api/admin/users")
            .set("Authorization", `Bearer ${customerToken}`);
        assert.equal(res.status, 403);
    });

    it("TC-NFR-SEC-03: chan JSON payload vuot qua gioi han 10kb (chong DoS payload lon)", async () => {
        const oversizedBody = { email: "a@b.com", password: "x".repeat(15 * 1024) };
        const res = await request(app)
            .post("/api/auth/login")
            .send(oversizedBody);
        assert.equal(res.status, 413);
    });

    it("TC-NFR-SEC-04: chong gia mao chu ky VNPAY khi thay doi 1 ky tu vnp_SecureHash", () => {
        const url = paymentService.generatePaymentUrl({ id: "ORD-SEC", total: 120000 });
        const params = Object.fromEntries(new URL(url).searchParams.entries());
        const originalHash = params.vnp_SecureHash;
        const flipped = (originalHash[0] === "a" ? "b" : "a") + originalHash.slice(1);
        assert.equal(paymentService.verifyPaymentSignature({ ...params, vnp_SecureHash: flipped }), false);
    });

    it("TC-NFR-SEC-05: kiem tra khong hardcode secret trong ma nguon config.js", () => {
        const configSource = fs.readFileSync(path.resolve(__dirname, "../../src/config/config.js"), "utf8");
        assert.match(configSource, /process\.env\.ACCESS_TOKEN_SECRET/);
        assert.match(configSource, /process\.env\.REFRESH_TOKEN_SECRET/);
        assert.equal(/vnp_HashSecret\s*=\s*["'][A-Za-z0-9]{10,}["']/.test(configSource), false);
    });

    it("TC-NFR-SEC-06: ma tran RBAC 5 vai tro chan Customer/Shipper/Employee/Manager truy cap route Admin", async () => {
        // KAN-203: /api/admin/branches (doc) mo cho Manager/Employee theo chi nhánh,
        // được kiểm chứng riêng trong test/api/roleScopedAdmin.test.js.
        const adminOnlyRoutes = [
            "/api/admin/flash-sales",
            "/api/admin/store-policies/shipping",
            "/api/admin/audit-logs",
        ];
        const nonAdminRoles = ["Customer", "Shipper", "Employee", "Manager"];

        for (const role of nonAdminRoles) {
            const id = `u-sec-${role.toLowerCase()}`;
            stubs.stub(userModel, "findStatusById", async () => ({
                id,
                role,
                isDelete: 0,
                isVerified: 1,
            }));
            const token = jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });

            for (const route of adminOnlyRoutes) {
                const res = await request(app)
                    .get(route)
                    .set("Authorization", `Bearer ${token}`);
                assert.equal(res.status, 403, `Expected 403 for ${role} on ${route}, got ${res.status}`);
            }
        }
    });

    it("TC-NFR-SEC-07: chong truy cap cheo chi nhanh (Cross-branch IDOR) cua Manager va Employee", async () => {
        // Manager gui branchId=999 van chi duoc truy van theo managerUserId tu JWT
        stubs.stub(userModel, "findStatusById", async () => ({
            id: "mgr-branch-1",
            role: "Manager",
            isDelete: 0,
            isVerified: 1,
            branch_id: 1,
        }));
        let managerCapturedArgs = null;
        stubs.stub(userModel, "findAllForManager", async (managerUserId, filters) => {
            managerCapturedArgs = { managerUserId, filters };
            return { users: [], total: 0, page: 1, limit: 10, totalPages: 1 };
        });

        const mgrToken = jwtUtils.generateAccessToken({ id: "mgr-branch-1", email: "m@test.com", role: "Manager" });
        const mgrRes = await request(app)
            .get("/api/users/staff?branchId=999")
            .set("Authorization", `Bearer ${mgrToken}`);
        assert.equal(mgrRes.status, 200);
        assert.equal(managerCapturedArgs.managerUserId, "mgr-branch-1");
        assert.equal(managerCapturedArgs.filters.branchId, undefined);

        // Employee gui branchId=999 van chi duoc truy van theo employeeId tu JWT
        stubs.stub(userModel, "findStatusById", async () => ({
            id: "emp-branch-2",
            role: "Employee",
            isDelete: 0,
            isVerified: 1,
            branch_id: 2,
        }));
        let empCapturedArgs = null;
        stubs.stub(orderService, "getEmployeeOrders", async (employeeId, query) => {
            empCapturedArgs = { employeeId, query };
            return { orders: [], total: 0, page: 1, totalPages: 1 };
        });

        const empToken = jwtUtils.generateAccessToken({ id: "emp-branch-2", email: "e@test.com", role: "Employee" });
        const empRes = await request(app)
            .get("/api/orders/staff?branchId=999")
            .set("Authorization", `Bearer ${empToken}`);
        assert.equal(empRes.status, 200);
        assert.equal(empCapturedArgs.employeeId, "emp-branch-2");
        assert.equal(empCapturedArgs.query.branchId, undefined);
    });

    it("TC-NFR-SEC-08: chong Open Redirect tren VNPAY returnUrl ngoai origin/path cau hinh", () => {
        assert.throws(
            () => paymentService.generatePaymentUrl(
                { id: "ORD-REDIRECT", total: 100000 },
                { returnUrl: "https://evil.attacker.com/payment-result" }
            ),
            (err) => err.statusCode === 400
        );
        assert.throws(
            () => paymentService.generatePaymentUrl(
                { id: "ORD-REDIRECT", total: 100000 },
                { returnUrl: "https://user:pass@localhost:5173/payment-result" }
            ),
            (err) => err.statusCode === 400
        );
        assert.throws(
            () => paymentService.generatePaymentUrl(
                { id: "ORD-REDIRECT", total: 100000 },
                { returnUrl: "javascript:alert(1)" }
            ),
            (err) => err.statusCode === 400
        );
    });

    it("TC-NFR-SEC-09: chong gia mao gia checkout (Price Tampering) truoc khi tao don", async () => {
        stubs.stub(userModel, "findStatusById", async () => ({
            id: "u-cust-tamper",
            role: "Customer",
            isDelete: 0,
            isVerified: 1,
        }));
        let orderServiceCalled = false;
        stubs.stub(orderService, "createOrderFromCart", async () => {
            orderServiceCalled = true;
            return { id: "should-not-happen" };
        });

        const customerToken = jwtUtils.generateAccessToken({
            id: "u-cust-tamper",
            email: "tamper@test.com",
            role: "Customer",
        });

        // Gui payload co expectedUnitPrice am hoac thieu -> chan 400 ngay tai API validation
        const res = await request(app)
            .post("/api/orders")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({
                branchId: 1,
                receiverName: "Attacker",
                phone: "0901234567",
                address: "1 Vo Van Ngan, Thu Duc",
                paymentMethod: "COD",
                provinceId: 202,
                toDistrictId: 1451,
                toWardCode: "20901",
                items: [{ bookId: 1, quantity: 1, expectedUnitPrice: -1000 }],
            });
        assert.equal(res.status, 400);
        assert.equal(orderServiceCalled, false);
    });

    it("TC-NFR-SEC-10: kiem tra bootstrapAdmin.js khong hardcode mat khau va bat buoc doc tu env", () => {
        const bootstrapSource = fs.readFileSync(
            path.resolve(__dirname, "../../src/scripts/bootstrapAdmin.js"),
            "utf8"
        );
        assert.match(bootstrapSource, /requiredEnvironmentValue\("BOOTSTRAP_ADMIN_PASSWORD"\)/);
        assert.match(bootstrapSource, /requiredEnvironmentValue\("BOOTSTRAP_ADMIN_EMAIL"\)/);
        assert.equal(/password\s*=\s*["'][A-Za-z0-9!@#$%^&*]{8,}["']/.test(bootstrapSource), false);
    });
});
