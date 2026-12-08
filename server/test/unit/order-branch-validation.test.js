const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const branchModel = require("../../src/models/branchModel");
const cartModel = require("../../src/models/cartModel");
const orderService = require("../../src/services/orderService");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const basePayload = { receiverName: "Nguyen Van A", phone: "0901234567", address: "1 Vo Van Ngan, Thu Duc" };

describe("Unit: checkout branch validation", () => {
    it("requires a positive integer branchId before loading the cart", async () => {
        let branchQueried = false;
        stubs.stub(branchModel, "findById", async () => { branchQueried = true; return null; });
        stubs.stub(cartModel, "findByUserId", async () => { throw new Error("cart should not be loaded"); });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", basePayload),
            (error) => error.statusCode === 400 && error.code === "BRANCH_NOT_AVAILABLE"
        );
        assert.equal(branchQueried, false);
    });

    it("rejects missing, deleted, or inactive branches before any order work", async () => {
        for (const branch of [null, { id: 4, is_active: false, isDelete: false }]) {
            stubs.restoreAll();
            let cartQueried = false;
            stubs.stub(branchModel, "findById", async () => branch);
            stubs.stub(cartModel, "findByUserId", async () => { cartQueried = true; return null; });

            await assert.rejects(
                () => orderService.createOrderFromCart("user-1", { ...basePayload, branchId: 4 }),
                (error) => error.statusCode === 409 && error.code === "BRANCH_NOT_AVAILABLE"
            );
            assert.equal(cartQueried, false);
        }
    });
});
