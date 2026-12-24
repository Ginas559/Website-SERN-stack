const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const branchService = require("../../src/services/branchService");
const flashSaleService = require("../../src/services/flashSaleService");
const ghnService = require("../../src/services/ghnService");
const storePolicyService = require("../../src/services/storePolicyService");
const auditLogService = require("../../src/services/auditLogService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

function stubAuthUser(role) {
    const id = `u-${role.toLowerCase()}`;
    stubs.stub(userModel, "findStatusById", async () => ({
        id,
        role,
        isDelete: 0,
        isVerified: 1,
    }));
    return jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });
}

describe("API: Branches, Flash Sales, Shipping & Store Policies", () => {
    it("TC-API-BRANCH-01: public GET /api/branches và GET /api/branches/:id trả dữ liệu & chặn ID sai (400)", async () => {
        stubs.stub(branchService, "getPublicBranches", async () => [
            { id: 1, code: "CN-TD", name: "Chi nhánh Thủ Đức", is_active: true },
        ]);
        stubs.stub(branchService, "getPublicBranchById", async (id) => ({
            id,
            code: "CN-TD",
            name: "Chi nhánh Thủ Đức",
            is_active: true,
        }));

        const listRes = await request(app).get("/api/branches");
        assert.equal(listRes.status, 200);

        const detailRes = await request(app).get("/api/branches/1");
        assert.equal(detailRes.status, 200);

        const invalidRes = await request(app).get("/api/branches/abc");
        assert.equal(invalidRes.status, 400);
    });

    it("TC-API-BRANCH-02: POST /api/admin/branches phân quyền Admin, chặn payload sai (400) và tạo thành công (201)", async () => {
        const customerToken = stubAuthUser("Customer");
        const forbidden = await request(app)
            .post("/api/admin/branches")
            .set("Authorization", `Bearer ${customerToken}`)
            .send({ code: "CN01", name: "CN 1", address: "1 Võ Văn Ngân", districtId: 1451 });
        assert.equal(forbidden.status, 403);

        const adminToken = stubAuthUser("Admin");
        const badCode = await request(app)
            .post("/api/admin/branches")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ code: "!", name: "CN 1", address: "1 Võ Văn Ngân", districtId: 1451 });
        assert.equal(badCode.status, 400);

        stubs.stub(branchService, "adminCreateBranch", async (payload) => ({
            id: 12,
            ...payload,
            is_active: false,
        }));

        const created = await request(app)
            .post("/api/admin/branches")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({
                code: "CN-Q1",
                name: "Chi nhánh Quận 1",
                address: "10 Nguyễn Huệ, Quận 1",
                districtId: 1442,
                provinceId: 202,
            });
        assert.equal(created.status, 201);
    });

    it("TC-API-FS-01: /api/admin/flash-sales kiểm tra RBAC, validation (400) và CRUD/status", async () => {
        const employeeToken = stubAuthUser("Employee");
        const forbidden = await request(app)
            .get("/api/admin/flash-sales")
            .set("Authorization", `Bearer ${employeeToken}`);
        assert.equal(forbidden.status, 403);

        const adminToken = stubAuthUser("Admin");
        stubs.stub(flashSaleService, "list", async () => [{ id: 1, name: "Flash Sale Tối", discountPercent: 30 }]);
        const listRes = await request(app)
            .get("/api/admin/flash-sales")
            .set("Authorization", `Bearer ${adminToken}`);
        assert.equal(listRes.status, 200);

        const badPayload = await request(app)
            .post("/api/admin/flash-sales")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({
                name: "Sale lỗi",
                discountPercent: 150,
                startsAt: "2026-12-15T10:00:00.000Z",
                endsAt: "2026-12-15T12:00:00.000Z",
                bookIds: [1],
            });
        assert.equal(badPayload.status, 400);

        stubs.stub(auditLogService, "recordSafely", async () => null);
        stubs.stub(flashSaleService, "changeStatus", async (id, isDeleted) => ({ id, isDeleted }));
        const statusRes = await request(app)
            .patch("/api/admin/flash-sales/1/status")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ isDeleted: true });
        assert.equal(statusRes.status, 200);

        const badStatus = await request(app)
            .patch("/api/admin/flash-sales/abc/status")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ isDeleted: true });
        assert.equal(badStatus.status, 400);
    });

    it("TC-API-SHIP-01: POST /api/shipping/calculate-fee validate đầu vào (400) và trả báo giá nội thành HCM (200)", async () => {
        const badReq = await request(app)
            .post("/api/shipping/calculate-fee")
            .send({ provinceId: 0, toDistrictId: 1451, toWardCode: "20901" });
        assert.equal(badReq.status, 400);

        const heavyReq = await request(app)
            .post("/api/shipping/calculate-fee")
            .send({ provinceId: 202, toDistrictId: 1451, toWardCode: "20901", weightInGrams: 50000 });
        assert.equal(heavyReq.status, 400);

        const badBranchReq = await request(app)
            .post("/api/shipping/calculate-fee")
            .send({ provinceId: 202, toDistrictId: 1451, toWardCode: "20901", branchId: "abc" });
        assert.equal(badBranchReq.status, 400);

        stubs.stub(ghnService, "calculateShippingFee", async () => ({
            shippingFee: 20000,
            deliveryType: "INTERNAL",
            deliveryProvider: "Nội thành TP.HCM",
            distanceKm: 4.1,
        }));

        const okRes = await request(app)
            .post("/api/shipping/calculate-fee")
            .send({
                provinceId: 202,
                toDistrictId: 1451,
                toWardCode: "20901",
                address: "1 Võ Văn Ngân, Thủ Đức",
                orderTotal: 120000,
                branchId: 17,
            });
        assert.equal(okRes.status, 200);
        assert.equal(okRes.body.data?.shippingFee ?? okRes.body.shippingFee, 20000);
    });

    it("TC-API-POL-01: /api/admin/store-policies/shipping phân quyền Admin, chặn số âm (400) và cập nhật (200)", async () => {
        const managerToken = stubAuthUser("Manager");
        const forbidden = await request(app)
            .get("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${managerToken}`);
        assert.equal(forbidden.status, 403);

        const adminToken = stubAuthUser("Admin");
        const badBody = await request(app)
            .put("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ freeThreshold: -5000 });
        assert.equal(badBody.status, 400);

        stubs.stub(storePolicyService, "updateShippingPolicy", async ({ freeThreshold }) => ({
            freeThreshold,
            updatedAt: "2026-12-15T14:00:00.000Z",
        }));

        const okRes = await request(app)
            .put("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ freeThreshold: 250000 });
        assert.equal(okRes.status, 200);
    });

    it("TC-API-POL-02: Admin updates perKmFee, while invalid rates and non-Admin updates are rejected", async () => {
        const managerToken = stubAuthUser("Manager");
        const forbidden = await request(app)
            .put("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${managerToken}`)
            .send({ perKmFee: 6000 });
        assert.equal(forbidden.status, 403);

        const adminToken = stubAuthUser("Admin");
        for (const perKmFee of [0, -1, 6000.5, 1000001]) {
            const invalid = await request(app)
                .put("/api/admin/store-policies/shipping")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ perKmFee });
            assert.equal(invalid.status, 400);
        }

        let updatePayload = null;
        stubs.stub(storePolicyService, "updateShippingPolicy", async (payload, adminUserId) => {
            updatePayload = { payload, adminUserId };
            return {
                freeThreshold: 250000,
                perKmFee: payload.perKmFee,
                updatedAt: "2026-12-15T14:00:00.000Z",
            };
        });

        const updated = await request(app)
            .put("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ perKmFee: 6000, expectedUpdatedAt: "2026-12-15T13:00:00.000Z" });

        assert.equal(updated.status, 200);
        assert.equal(updated.body.data.perKmFee, 6000);
        assert.equal(Object.hasOwn(updated.body.data, "standardFee"), false);
        assert.equal(updatePayload.payload.perKmFee, 6000);
        assert.equal(updatePayload.payload.freeThreshold, undefined);
        assert.equal(updatePayload.adminUserId, "u-admin");

        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({
            freeThreshold: 250000,
            perKmFee: 5000,
            minFee: 15000,
            updatedAt: "2026-12-15T14:00:00.000Z",
        }));
        const policy = await request(app)
            .get("/api/admin/store-policies/shipping")
            .set("Authorization", `Bearer ${adminToken}`);
        assert.equal(policy.status, 200);
        assert.equal(policy.body.data.perKmFee, 5000);
        assert.equal(Object.hasOwn(policy.body.data, "standardFee"), false);
        assert.equal(Object.hasOwn(policy.body.data, "maxFee"), false);
    });
});
