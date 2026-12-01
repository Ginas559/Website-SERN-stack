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
});
