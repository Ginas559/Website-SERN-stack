const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("API: checkout branch validation", () => {
    it("requires branchId on authenticated order creation", async () => {
        const token = jwtUtils.generateAccessToken({ id: "customer-1", email: "customer@example.com", role: "Customer" });
        stubs.stub(userModel, "findStatusById", async (id) => ({ id, role: "Customer", isDelete: 0, isVerified: 1 }));

        const response = await request(app)
            .post("/api/orders")
            .set("Authorization", `Bearer ${token}`)
            .send({
                receiverName: "Nguyen Van A",
                phone: "0901234567",
                address: "1 Vo Van Ngan, Thu Duc",
                paymentMethod: "COD",
                toDistrictId: 1451,
                toWardCode: "20901",
                provinceId: 202
            });

        assert.equal(response.status, 400);
        assert.ok(response.body.errors.some((error) => error.field === "branchId"));
    });
});
