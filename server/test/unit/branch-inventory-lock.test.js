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
            if (/SELECT id FROM dbo\.books WITH \(UPDLOCK, HOLDLOCK\)/i.test(queryText)) {
                events.push("book-lock");
                return { rowsAffected: [0], recordset: [] };
            }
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

        assert.deepEqual(events, ["begin", "book-lock", "branch-lock", "stock-write", "total-sync", "commit"]);
        assert.equal(state.committed, true);
        assert.equal(result.total_quantity, 8);
    });

    it("locks the book before the branch for quantity updates", async () => {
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

        assert.deepEqual(events, ["begin", "book-lock", "branch-lock", "total-sync", "inventory-sync", "commit"]);
    });

    it("locks distinct book rows in ascending order", async () => {
        const lockedBookIds = [];
        class FakeRequest {
            input(name, _type, value) { this.bookId = value; return this; }
            async query() { lockedBookIds.push(this.bookId); return { recordset: [] }; }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await branchInventoryModel.lockBooksForStockUpdate("tx", [5, 2, 5, 0]);

        assert.deepEqual(lockedBookIds, [2, 5]);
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
        assert.deepEqual(events, ["begin", "book-lock", "branch-lock", "rollback"]);
    });

    it("conditionally deducts branch stock and synchronizes the total book quantity", async () => {
        const queries = [];
        class FakeRequest {
            constructor(transaction) { assert.equal(transaction, "tx"); this.inputs = new Map(); }
            input(name, _type, value) { this.inputs.set(name, value); return this; }
            async query(queryText) {
                queries.push({ queryText, inputs: new Map(this.inputs) });
                if (/UPDATE dbo\.branch_inventory/i.test(queryText)) return { recordset: [{ quantity: 4 }] };
                if (/UPDATE dbo\.books/i.test(queryText)) return { recordset: [{ quantity: 12 }] };
                return { recordset: [] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        const result = await branchInventoryModel.deductStock("tx", 9, 2, 3);

        assert.equal(result, 4);
        assert.equal(queries.length, 3);
        assert.match(queries[0].queryText, /FROM dbo\.books WITH \(UPDLOCK, HOLDLOCK\)/);
        assert.equal(queries[1].inputs.get("branch_id"), 9);
        assert.equal(queries[1].inputs.get("book_id"), 2);
        assert.equal(queries[1].inputs.get("quantity"), 3);
        assert.match(queries[1].queryText, /quantity >= @quantity/);
        assert.match(queries[2].queryText, /UPDATE dbo\.books/);
    });

    it("does not synchronize total quantity when branch stock deduction fails", async () => {
        const queries = [];
        class FakeRequest {
            constructor() { this.inputs = new Map(); }
            input(name, _type, value) { this.inputs.set(name, value); return this; }
            async query(queryText) {
                queries.push(queryText);
                return { recordset: [] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await assert.rejects(() => branchInventoryModel.deductStock("tx", 9, 2, 3), (error) => error.statusCode === 409);
        assert.equal(queries.length, 2);
        assert.match(queries[1], /UPDATE dbo\.branch_inventory/);
    });

    it("restores stock to the branch and synchronizes aggregate quantity", async () => {
        const queries = [];
        class FakeRequest {
            constructor() { this.inputs = new Map(); }
            input(name, _type, value) { this.inputs.set(name, value); return this; }
            async query(queryText) {
                queries.push({ queryText, inputs: new Map(this.inputs) });
                if (/FROM dbo\.branches WITH \(UPDLOCK, HOLDLOCK\)/i.test(queryText)) return { recordset: [{ id: 9 }] };
                if (/FROM dbo\.branch_inventory WITH \(UPDLOCK, HOLDLOCK\)/i.test(queryText)) return { recordset: [{ quantity: 4 }] };
                if (/UPDATE dbo\.books/i.test(queryText)) return { recordset: [{ quantity: 13 }] };
                return { recordset: [] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await branchInventoryModel.restoreStock("tx", 9, 2, 3);

        assert.match(queries[0].queryText, /FROM dbo\.books WITH \(UPDLOCK, HOLDLOCK\)/);
        assert.match(queries[1].queryText, /dbo\.branches WITH \(UPDLOCK, HOLDLOCK\)/);
        assert.match(queries[2].queryText, /dbo\.branch_inventory WITH \(UPDLOCK, HOLDLOCK\)/);
        assert.match(queries[3].queryText, /SET quantity = quantity \+ @quantity/);
        assert.equal(queries[3].inputs.get("branch_id"), 9);
        assert.equal(queries[3].inputs.get("book_id"), 2);
        assert.equal(queries[3].inputs.get("quantity"), 3);
        assert.match(queries[4].queryText, /UPDATE dbo\.books/);
    });

    it("inserts a branch inventory row when cancellation restores missing stock", async () => {
        const queries = [];
        class FakeRequest {
            constructor() { this.inputs = new Map(); }
            input(name, _type, value) { this.inputs.set(name, value); return this; }
            async query(queryText) {
                queries.push(queryText);
                if (/FROM dbo\.branches WITH \(UPDLOCK, HOLDLOCK\)/i.test(queryText)) return { recordset: [{ id: 9 }] };
                if (/UPDATE dbo\.books/i.test(queryText)) return { recordset: [{ quantity: 3 }] };
                return { recordset: [] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await branchInventoryModel.restoreStock("tx", 9, 2, 3);

        assert.ok(queries.some((queryText) => /INSERT INTO dbo\.branch_inventory/.test(queryText)));
        assert.ok(queries.some((queryText) => /UPDATE dbo\.books/.test(queryText)));
    });
});
