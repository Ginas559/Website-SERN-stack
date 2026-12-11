const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const discountModel = require("../../src/models/discountModel");
const auditLogModel = require("../../src/models/auditLogModel");
const statisticsService = require("../../src/services/statisticsService");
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
        assert.deepEqual(healthRes.body, { status: "ok" });
    });

    it("TC-API-02: GET route khong ton tai tra ve 404", async () => {
        const res = await request(app).get("/api/non-existent-endpoint");
        assert.equal(res.status, 404);
    });

    it("TC-API-03: POST auth chan payload khong hop le voi 400", async () => {
        const regRes = await request(app).post("/api/auth/register").send({ username: "ab", email: "bad-email", password: "123", confirmPassword: "456" });
        assert.equal(regRes.status, 400);

        const loginRes = await request(app).post("/api/auth/login").send({ email: "not-an-email", password: "" });
        assert.equal(loginRes.status, 400);
    });

    it("TC-API-04: Endpoint yeu cau dang nhap tra ve 401 khi thieu token", async () => {
        assert.equal((await request(app).get("/api/cart")).status, 401);
        assert.equal((await request(app).post("/api/orders").send({})).status, 401);
    });

    it("TC-API-05: GET /api/discounts tra ve danh sach tu model", async () => {
        stubs.stub(discountModel, "findAll", async () => ({ discounts: [{ id: 1, code: "WELCOME10" }], total: 1, page: 1, limit: 10, totalPages: 1 }));
        const res = await request(app).get("/api/discounts");
        assert.equal(res.status, 200);
        assert.equal(res.body.discounts[0].code, "WELCOME10");
    });

    it("TC-API-06: Admin endpoint phan quyen Customer va Admin", async () => {
        const customerToken = jwtUtils.generateAccessToken({ id: "u-cust", email: "c@test.com", role: "Customer" });
        const adminToken = jwtUtils.generateAccessToken({ id: "u-adm", email: "a@test.com", role: "Admin" });
        stubs.stub(userModel, "findStatusById", async (id) => ({ id, role: id === "u-adm" ? "Admin" : "Customer", isDelete: 0, isVerified: 1 }));
        stubs.stub(discountModel, "findAll", async () => ({ discounts: [], total: 0, page: 1, limit: 10, totalPages: 0 }));

        assert.equal((await request(app).get("/api/admin/discounts").set("Authorization", `Bearer ${customerToken}`)).status, 403);
        assert.equal((await request(app).get("/api/admin/discounts").set("Authorization", `Bearer ${adminToken}`)).status, 200);
    });

    it("TC-API-07: GET /api/books chan tham so sai voi 400", async () => {
        assert.equal((await request(app).get("/api/books?page=0")).status, 400);
        assert.equal((await request(app).get("/api/books/abc")).status, 400);
    });

    it("TC-API-08: VNPAY IPN checksum sai tra ve RspCode 97", async () => {
        const res = await request(app).get("/api/payment/vnpay/ipn?vnp_SecureHash=invalid");
        assert.equal(res.status, 200);
        assert.equal(res.body.RspCode, "97");
    });

    it("TC-API-09: Shipper endpoint chan Customer voi 403", async () => {
        const token = jwtUtils.generateAccessToken({ id: "u-cust", email: "c@test.com", role: "Customer" });
        stubs.stub(userModel, "findStatusById", async () => ({ id: "u-cust", role: "Customer", isDelete: 0 }));
        assert.equal((await request(app).get("/api/shipper/assignments").set("Authorization", `Bearer ${token}`)).status, 403);
    });

    it("passes the branch filter through the dashboard summary and rejects malformed branch IDs", async () => {
        const token = jwtUtils.generateAccessToken({ id: "u-adm", email: "a@test.com", role: "Admin" });
        stubs.stub(userModel, "findStatusById", async () => ({ id: "u-adm", role: "Admin", isDelete: 0, isVerified: 1 }));
        let filters;
        stubs.stub(statisticsService, "getDashboardSummary", async (value) => {
            filters = value;
            return { overview: {}, revenueChart: {}, topBooks: [], categories: [], recentOrders: [], promotionAnalytics: {}, reviewAnalytics: {} };
        });

        const response = await request(app)
            .get("/api/admin/statistics/summary?timeRange=7days&groupBy=day&branchId=9")
            .set("Authorization", `Bearer ${token}`);
        assert.equal(response.status, 200);
        assert.deepEqual(filters, { timeRange: "7days", groupBy: "day", startDate: undefined, endDate: undefined, branchId: 9 });

        const invalid = await request(app)
            .get("/api/admin/statistics/summary?branchId=bad")
            .set("Authorization", `Bearer ${token}`);
        assert.equal(invalid.status, 400);
        assert.equal(invalid.body.message, "Dữ liệu không hợp lệ.");
    });

    it("TC-API-10: audit log chi cho Admin truy cap", async () => {
        const customerToken = jwtUtils.generateAccessToken({ id: "u-cust", email: "c@test.com", role: "Customer" });
        const adminToken = jwtUtils.generateAccessToken({ id: "u-adm", email: "a@test.com", role: "Admin" });
        stubs.stub(userModel, "findStatusById", async (id) => ({ id, role: id === "u-adm" ? "Admin" : "Customer", isDelete: 0, isVerified: 1 }));
        stubs.stub(auditLogModel, "findAll", async () => ({
            rows: [{ id: 1, action: "UPDATE_BOOK", entity_type: "BOOK", entity_id: "book-1" }],
            total: 1,
        }));

        assert.equal((await request(app).get("/api/admin/audit-logs").set("Authorization", `Bearer ${customerToken}`)).status, 403);
        const adminRes = await request(app).get("/api/admin/audit-logs?limit=10").set("Authorization", `Bearer ${adminToken}`);
        assert.equal(adminRes.status, 200);
        assert.deepEqual(adminRes.body.pagination, { page: 1, limit: 10, total: 1, totalPages: 1 });
        assert.equal(adminRes.body.data[0].action, "UPDATE_BOOK");
    });
});
