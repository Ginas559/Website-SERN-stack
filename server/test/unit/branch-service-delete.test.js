const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const branchService = require("../../src/services/branchService");
const branchModel = require("../../src/models/branchModel");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const orderModel = require("../../src/models/orderModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function setupDelete({ branch = { id: 9, is_default: false, is_active: true }, staff = null, assignment = null, pendingOrder = null, stock = 0 } = {}) {
    const events = [];
    const state = { committed: false, rolledBack: false };
    class FakeTransaction {
        async begin() { events.push("begin"); }
        async commit() { state.committed = true; events.push("commit"); }
        async rollback() { state.rolledBack = true; events.push("rollback"); }
    }
    stubs.stub(sql, "connect", async () => ({}));
    stubs.stub(sql, "Transaction", FakeTransaction);
    stubs.stub(branchModel, "findByIdForUpdate", async (id, transaction) => {
        events.push("branch-lock");
        assert.equal(id, 9);
        assert.ok(transaction instanceof FakeTransaction);
        return branch;
    });
    stubs.stub(branchModel, "findInternalStaffForUpdate", async (_id, transaction) => {
        events.push("staff-check");
        assert.ok(transaction instanceof FakeTransaction);
        return staff;
    });
    stubs.stub(orderAssignmentModel, "findUnfinishedByBranchId", async (_id, transaction) => {
        events.push("assignment-check");
        assert.ok(transaction instanceof FakeTransaction);
        return assignment;
    });
    stubs.stub(orderModel, "findNonterminalByBranchId", async (_id, transaction) => {
        events.push("order-check");
        assert.ok(transaction instanceof FakeTransaction);
        return pendingOrder;
    });
    stubs.stub(branchModel, "getTotalStockByBranch", async (_id, transaction) => {
        events.push("stock-check");
        assert.ok(transaction instanceof FakeTransaction);
        return stock;
    });
    stubs.stub(branchModel, "softDelete", async (_id, transaction) => {
        events.push("soft-delete");
        assert.ok(transaction instanceof FakeTransaction);
        return { id: 9, isDelete: true };
    });
    return { events, state };
}

describe("Unit: transactional branch deletion guards", () => {
    it("locks the branch first, checks dependencies and stock, then soft-deletes atomically", async () => {
        const { events, state } = setupDelete();
        const deleted = await branchService.adminDeleteBranch(9);

        assert.deepEqual(events, ["begin", "branch-lock", "staff-check", "assignment-check", "order-check", "stock-check", "soft-delete", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(state.rolledBack, false);
        assert.equal(deleted.isDelete, true);
    });

    it("rolls back before checking dependencies when the branch is default or missing", async () => {
        const defaultCase = setupDelete({ branch: { id: 9, is_default: true } });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 400);
        assert.deepEqual(defaultCase.events, ["begin", "branch-lock", "rollback"]);
        assert.equal(defaultCase.state.committed, false);

        stubs.restoreAll();
        const missingCase = setupDelete({ branch: null });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 404);
        assert.deepEqual(missingCase.events, ["begin", "branch-lock", "rollback"]);
    });

    it("blocks even pending or soft-deleted internal staff references", async () => {
        const { events, state } = setupDelete({ staff: { id: "staff-1", role: "Manager", isVerified: false, isDelete: true } });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 409);
        assert.deepEqual(events, ["begin", "branch-lock", "staff-check", "rollback"]);
        assert.equal(state.rolledBack, true);
    });

    it("blocks branches with pending orders even when no Shipper assignment exists", async () => {
        const { events, state } = setupDelete({ pendingOrder: { id: "order-1", status: 0 } });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 409);
        assert.deepEqual(events, ["begin", "branch-lock", "staff-check", "assignment-check", "order-check", "rollback"]);
        assert.equal(state.committed, false);
    });

    it("blocks nonterminal Shipper assignments and positive stock", async () => {
        const assignmentCase = setupDelete({ assignment: { id: "assignment-1", status: "ACCEPTED" } });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 409);
        assert.deepEqual(assignmentCase.events, ["begin", "branch-lock", "staff-check", "assignment-check", "rollback"]);

        stubs.restoreAll();
        const stockCase = setupDelete({ stock: 2 });
        await assert.rejects(() => branchService.adminDeleteBranch(9), (error) => error.statusCode === 400);
        assert.deepEqual(stockCase.events, ["begin", "branch-lock", "staff-check", "assignment-check", "order-check", "stock-check", "rollback"]);
    });
});
