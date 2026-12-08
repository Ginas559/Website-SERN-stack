const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const branchModel = require("../../src/models/branchModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const bookModel = require("../../src/models/bookModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function createRequestStub(events) {
    return class FakeRequest {
        input() { return this; }
        async query(queryText) {
            if (/UPDATE dbo\.branch_inventory/i.test(queryText)) {
                events.push("stock-write");
                return { rowsAffected: [1], recordset: [] };
            }
            if (/UPDATE dbo\.books/i.test(queryText)) {
                events.push("total-sync");
                return { rowsAffected: [1], recordset: [{ quantity: 8 }] };
            }
            return { rowsAffected: [0], recordset: [] };
        }
    };
}

describe("Unit: branch inventory write locking", () => {
    it("locks and rechecks the branch before changing stock", async () => {
        const events = [];
        const state = { committed: false };
        class FakeTransaction {
            async begin() { events.push("begin"); }
            async commit() { state.committed = true; events.push("commit"); }
            async rollback() { events.push("rollback"); }
        }
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", createRequestStub(events));
        stubs.stub(branchModel, "findByIdForUpdate", async (_branchId, transaction) => {
            assert.ok(transaction instanceof FakeTransaction);
            events.push("branch-lock");
            return { id: 9, isDelete: false };
        });

        const result = await branchInventoryModel.setStock(9, 2, 8);

        assert.deepEqual(events, ["begin", "branch-lock", "stock-write", "total-sync", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(result.total_quantity, 8);
    });

    it("locks the branch before a book quantity update to keep branch-first lock order", async () => {
        const events = [];
        class FakeTransaction {
            async begin() { events.push("begin"); }
            async commit() { events.push("commit"); }
            async rollback() { events.push("rollback"); }
        }
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", createRequestStub(events));
        stubs.stub(branchInventoryModel, "lockBranchForStockUpdate", async (transaction, branchId) => {
            assert.ok(transaction instanceof FakeTransaction);
            assert.equal(branchId, 9);
            events.push("branch-lock");
            return 9;
        });
        stubs.stub(branchInventoryModel, "setDefaultBranchStockInTransaction", async (_transaction, _bookId, _quantity, branchId) => {
            assert.equal(branchId, 9);
            events.push("inventory-sync");
            return 8;
        });

        await bookModel.update(2, { quantity: 8, branchId: 9 });

        assert.deepEqual(events, ["begin", "branch-lock", "total-sync", "inventory-sync", "commit"]);
    });

    it("locks branch rows in deterministic order before seeding inventory", async () => {
        const capturedQueries = [];
        class FakeRequest {
            input() { return this; }
            async query(queryText) {
                capturedQueries.push(queryText);
                return { rowsAffected: [0], recordset: [] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await branchInventoryModel.seedBookAcrossBranches({}, 3, { defaultBranchId: 9, initialQuantity: 5 });

        assert.match(capturedQueries[0], /SELECT id\s+FROM dbo\.branches WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE isDelete = 0\s+ORDER BY id ASC/);
        assert.match(capturedQueries[1], /FROM dbo\.branches AS br WITH \(UPDLOCK, HOLDLOCK\)/);
        assert.match(capturedQueries[1], /WHERE br\.isDelete = 0/);
    });

    it("does not write inventory after the branch was soft-deleted", async () => {
        const events = [];
        class FakeTransaction {
            async begin() { events.push("begin"); }
            async commit() { events.push("commit"); }
            async rollback() { events.push("rollback"); }
        }
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", createRequestStub(events));
        stubs.stub(branchModel, "findByIdForUpdate", async () => {
            events.push("branch-lock");
            return null;
        });

        await assert.rejects(() => branchInventoryModel.setStock(9, 2, 8), (error) => error.statusCode === 404);
        assert.deepEqual(events, ["begin", "branch-lock", "rollback"]);
    });
});
