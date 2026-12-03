const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const discountModel = require("../../src/models/discountModel");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("API: Express endpoints (supertest)", () => {
    it("TC-API-01: GET / va GET /api/health tra ve 200 OK", async () => {
        const rootRes = await request(app).get("/");
        assert.equal(rootRes.status, 200);
        assert.match(rootRes.body.message, /SERN Bookstore/);

        const healthRes = await request(app).get("/api/health");
        assert.equal(healthRes.status, 200);
        assert.deepEqual(healthRes.body, { status: "ok" });
    });

    it("TC-API-02: GET route khong ton tai tra ve 404", async () => {
        const res = await request(app).get("/api/non-existent-endpoint");
        assert.equal(res.status, 404);
    });

    it("TC-API-03: POST /api/auth/register & /api/auth/login chan payload khong hop le voi 400", async () => {
        const regRes = await request(app)
            .post("/api/auth/register")
            .send({ username: "ab", email: "bad-email", password: "123", confirmPassword: "456" });
        assert.equal(regRes.status, 400);

        const loginRes = await request(app)
            .post("/api/auth/login")
            .send({ email: "not-an-email", password: "" });
        assert.equal(loginRes.status, 400);
    });

    it("TC-API-04: Endpoint yeu cau dang nhap (/api/cart, /api/orders) tra ve 401 khi thieu token", async () => {
        const cartRes = await request(app).get("/api/cart");
        assert.equal(cartRes.status, 401);

        const orderRes = await request(app).post("/api/orders").send({});
        assert.equal(orderRes.status, 401);
    });

    it("TC-API-05: GET /api/discounts tra ve 200 va danh sach khuyen mai tu model", async () => {
        stubs.stub(discountModel, "findAll", async () => ({
            discounts: [{ id: 1, code: "WELCOME10", discount_type: "PERCENT", value: 10, maxDiscountValue: 50000, minimumOrderValue: 100000, quantity: 100, usedCount: 5 }],
            total: 1,
            page: 1,
            limit: 10,
            totalPages: 1
        }));

        const res = await request(app).get("/api/discounts");
        assert.equal(res.status, 200);
        assert.equal(res.body.discounts.length, 1);
        assert.equal(res.body.discounts[0].code, "WELCOME10");
    });

    it("TC-API-06: Admin endpoint tra ve 403 neu Customer goi, va 200 neu Admin goi", async () => {
        const customerToken = jwtUtils.generateAccessToken({ id: "u-cust", email: "c@test.com", role: "Customer" });
        const adminToken = jwtUtils.generateAccessToken({ id: "u-adm", email: "a@test.com", role: "Admin" });

        stubs.stub(userModel, "findStatusById", async (id) => {
            if (id === "u-cust") return { id, role: "Customer", isDelete: 0, isVerified: 1 };
            if (id === "u-adm") return { id, role: "Admin", isDelete: 0, isVerified: 1 };
            return null;
        });
        stubs.stub(discountModel, "findAll", async () => ({
            discounts: [],
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 0
        }));

        const forbiddenRes = await request(app)
            .get("/api/admin/discounts")
            .set("Authorization", `Bearer ${customerToken}`);
        assert.equal(forbiddenRes.status, 403);

        const okRes = await request(app)
            .get("/api/admin/discounts")
            .set("Authorization", `Bearer ${adminToken}`);
        assert.equal(okRes.status, 200);
    });

    it("TC-API-07: GET /api/books va /api/books/:id chan tham so sai voi 400", async () => {
        const badPage = await request(app).get("/api/books?page=0");
        assert.equal(badPage.status, 400);

        const badId = await request(app).get("/api/books/abc");
        assert.equal(badId.status, 400);
    });

    it("TC-API-08: GET /api/payment/vnpay/ipn tra ve RspCode 97 khi checksum sai", async () => {
        const res = await request(app).get("/api/payment/vnpay/ipn?vnp_SecureHash=invalid");
        assert.equal(res.status, 200);
        assert.equal(res.body.RspCode, "97");
    });

    it("TC-API-09: GET /api/shipper/assignments chan Customer voi 403", async () => {
        const customerToken = jwtUtils.generateAccessToken({ id: "u-cust", email: "c@test.com", role: "Customer" });
        stubs.stub(userModel, "findStatusById", async () => ({ id: "u-cust", role: "Customer", isDelete: 0 }));

        const res = await request(app)
            .get("/api/shipper/assignments")
            .set("Authorization", `Bearer ${customerToken}`);
        assert.equal(res.status, 403);
    });
});
