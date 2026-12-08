const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderAssignmentService = require("../../src/services/orderAssignmentService");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const { sql } = require("../../src/config/connectDB");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

const SHIPPER_ID = "2fdb7171-1b32-4b1c-9459-ecbe470d2e03";
const ORDER_ID = "3fdb7171-1b32-4b1c-9459-ecbe470d2e03";
const ADMIN_ID = "4fdb7171-1b32-4b1c-9459-ecbe470d2e03";

function stubAssignmentCreation({ shipperDeleted = false, branchDeleted = false, assignerDeleted = false } = {}) {
    const transactionState = { committed: false, rolledBack: false };
    let created = false;

    class FakeTransaction {
        async begin() {}
        async commit() { transactionState.committed = true; }
        async rollback() { transactionState.rolledBack = true; }
    }

    stubs.stub(orderAssignmentModel, "connectDB", async () => ({}));
    stubs.stub(sql, "Transaction", FakeTransaction);
    stubs.stub(orderAssignmentModel, "findUserSnapshot", async () => ({
        id: SHIPPER_ID,
        role: "Shipper",
        branch_id: 9,
        isDelete: shipperDeleted,
        isVerified: true
    }));
    stubs.stub(orderAssignmentModel, "findOrderSnapshot", async () => ({ id: ORDER_ID, branch_id: 9 }));
    stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({
        id: 9,
        isDelete: branchDeleted,
        is_active: true
    }));
    stubs.stub(orderAssignmentModel, "findUserForAssignment", async (userId) => userId === SHIPPER_ID
        ? { id: SHIPPER_ID, role: "Shipper", branch_id: 9, isDelete: shipperDeleted, isVerified: true }
        : { id: ADMIN_ID, role: "Admin", branch_id: null, isDelete: assignerDeleted, isVerified: true });
    stubs.stub(orderAssignmentModel, "findOrderForAssignment", async () => ({
        id: ORDER_ID,
        status: 1,
        branch_id: 9,
        ghn_info: JSON.stringify({ deliveryType: "INTERNAL" })
    }));
    stubs.stub(orderAssignmentModel, "findActiveByOrderId", async () => null);
    stubs.stub(orderAssignmentModel, "create", async (assignment) => {
        created = true;
        return assignment;
    });

    return { transactionState, wasCreated: () => created };
}

async function assignOrder() {
    return orderAssignmentService.assignInternalOrderToShipper({
        orderId: ORDER_ID,
        shipperId: SHIPPER_ID,
        assignedBy: ADMIN_ID
    });
}

describe("Unit: SQL Server BIT flags in order assignment guards", () => {
    it("rejects a blocked Shipper represented by a boolean BIT before assignment", async () => {
        const state = stubAssignmentCreation({ shipperDeleted: true });

        await assert.rejects(assignOrder, (error) => error.statusCode === 404);
        assert.equal(state.wasCreated(), false);
        assert.equal(state.transactionState.rolledBack, true);
    });

    it("rejects a deleted branch represented by a boolean BIT", async () => {
        const state = stubAssignmentCreation({ branchDeleted: true });

        await assert.rejects(assignOrder, (error) => error.statusCode === 409);
        assert.equal(state.wasCreated(), false);
        assert.equal(state.transactionState.rolledBack, true);
    });

    it("rejects a blocked Admin assigner represented by a boolean BIT", async () => {
        const state = stubAssignmentCreation({ assignerDeleted: true });

        await assert.rejects(assignOrder, (error) => error.statusCode === 403);
        assert.equal(state.wasCreated(), false);
        assert.equal(state.transactionState.rolledBack, true);
    });

    it("rejects listing assignments for a blocked Shipper represented by a boolean BIT", async () => {
        let branchLookedUp = false;
        stubs.stub(orderAssignmentModel, "findUserForAssignment", async () => ({
            id: SHIPPER_ID,
            role: "Shipper",
            branch_id: 9,
            isDelete: true,
            isVerified: true
        }));
        stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => {
            branchLookedUp = true;
            return { id: 9, isDelete: false, is_active: true };
        });
        stubs.stub(orderAssignmentModel, "findForShipper", async () => ({ assignments: [] }));

        await assert.rejects(
            () => orderAssignmentService.getAssignmentsForShipper({ shipperId: SHIPPER_ID }),
            (error) => error.statusCode === 403
        );
        assert.equal(branchLookedUp, false);
    });
});
