const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const orderAssignmentService = require("../../src/services/orderAssignmentService");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const ORDER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e501";
const SHIPPER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e502";
const ADMIN_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e503";

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function stubTransaction(stubState) {
    class FakeTransaction {
        begin() { stubState.events.push("tx:begin"); }
        async commit() { stubState.events.push("tx:commit"); }
        async rollback() { stubState.events.push("tx:rollback"); }
    }
    stubs.stub(sql, "Transaction", FakeTransaction);
    stubs.stub(orderAssignmentModel, "connectDB", async () => ({}));
}

function stubHappyPathAfterSnapshots(stubState, { shipperBranchId, orderBranchId }) {
    stubs.stub(orderAssignmentModel, "findUserSnapshot", async () => {
        stubState.events.push("userSnapshot:start");
        await delay(10);
        stubState.events.push("userSnapshot:end");
        return { id: SHIPPER_ID, role: "Shipper", branch_id: shipperBranchId, isVerified: 1, isDelete: 0 };
    });
    stubs.stub(orderAssignmentModel, "findOrderSnapshot", async () => {
        stubState.events.push("orderSnapshot:start");
        await delay(10);
        stubState.events.push("orderSnapshot:end");
        return { id: ORDER_ID, status: 1, branch_id: orderBranchId, ghn_info: { deliveryType: "INTERNAL" } };
    });
    stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({ id: orderBranchId, is_active: 1, isDelete: 0 }));
    stubs.stub(orderAssignmentModel, "findUserForAssignment", async (userId) => {
        if (userId === ADMIN_ID) return { id: ADMIN_ID, role: "Admin", isDelete: 0 };
        return { id: SHIPPER_ID, role: "Shipper", branch_id: shipperBranchId, isVerified: 1, isDelete: 0 };
    });
    stubs.stub(orderAssignmentModel, "findOrderForAssignment", async () => ({
        id: ORDER_ID, status: 1, branch_id: orderBranchId, ghn_info: { deliveryType: "INTERNAL" }
    }));
    stubs.stub(orderAssignmentModel, "findActiveByOrderId", async () => null);
    stubs.stub(orderAssignmentModel, "create", async (payload) => ({ id: "assignment-1", ...payload }));
}

describe("Unit: assignInternalOrderToShipper transaction lookups", () => {
    it("reads shipper and order snapshots sequentially on the same transaction", async () => {
        const stubState = { events: [] };
        stubTransaction(stubState);
        stubHappyPathAfterSnapshots(stubState, { shipperBranchId: 1, orderBranchId: 1 });

        const result = await orderAssignmentService.assignInternalOrderToShipper({
            orderId: ORDER_ID,
            shipperId: SHIPPER_ID,
            assignedBy: ADMIN_ID
        });

        assert.equal(result.orderId, ORDER_ID);
        assert.equal(result.shipperId, SHIPPER_ID);
        assert.equal(result.assignedBy, ADMIN_ID);
        const order = stubState.events;
        assert.ok(order.indexOf("userSnapshot:end") < order.indexOf("orderSnapshot:start"),
            `snapshots must not overlap on one transaction, got: ${order.join(", ")}`);
        assert.ok(order.includes("tx:commit"));
        assert.ok(!order.includes("tx:rollback"));
    });

    it("rejects with 409 when shipper and order belong to different branches and rolls back", async () => {
        const stubState = { events: [] };
        stubTransaction(stubState);
        stubHappyPathAfterSnapshots(stubState, { shipperBranchId: 1, orderBranchId: 2 });

        await assert.rejects(
            () => orderAssignmentService.assignInternalOrderToShipper({
                orderId: ORDER_ID,
                shipperId: SHIPPER_ID,
                assignedBy: ADMIN_ID
            }),
            (error) => {
                assert.equal(error.statusCode, 409);
                assert.equal(error.message, "Shipper và đơn hàng phải thuộc cùng một chi nhánh.");
                return true;
            }
        );
        assert.ok(stubState.events.includes("tx:rollback"));
        assert.ok(!stubState.events.includes("tx:commit"));
    });
});
