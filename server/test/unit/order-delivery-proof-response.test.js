const assert = require("node:assert/strict");
const { afterEach, describe, it } = require("node:test");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderModel = require("../../src/models/orderModel");
const orderService = require("../../src/services/orderService");

const ORDER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e501";
const CUSTOMER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e502";
const EMPLOYEE_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e503";
const PROOF_URL = "https://cdn.example/proof.jpg";
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Proof of Delivery order detail response", () => {
    it("returns both POD field names for customer, employee, and admin details", async () => {
        stubs.stub(orderModel, "findById", async () => ({
            id: ORDER_ID,
            user_id: CUSTOMER_ID,
            delivery_proof_image: PROOF_URL,
            ghn_info: null,
            items: [],
        }));

        for (const actor of [
            { role: "Customer", userId: CUSTOMER_ID },
            { role: "Employee", userId: EMPLOYEE_ID },
            { role: "Admin", userId: null },
        ]) {
            const result = await orderService.getOrderDetails(ORDER_ID, actor.userId, { actorRole: actor.role });
            assert.equal(result.delivery_proof_image, PROOF_URL, actor.role);
            assert.equal(result.deliveryProofImage, PROOF_URL, actor.role);
        }
    });

    it("returns null POD fields when an order has no proof", async () => {
        stubs.stub(orderModel, "findById", async () => ({
            id: ORDER_ID,
            user_id: CUSTOMER_ID,
            delivery_proof_image: null,
            ghn_info: null,
            items: [],
        }));

        const result = await orderService.getOrderDetails(ORDER_ID, CUSTOMER_ID, { actorRole: "Customer" });
        assert.equal(result.delivery_proof_image, null);
        assert.equal(result.deliveryProofImage, null);
    });
});
