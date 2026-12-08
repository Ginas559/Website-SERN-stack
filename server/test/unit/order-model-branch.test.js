const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderModel = require("../../src/models/orderModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: order branch persistence", () => {
    it("binds branchId and inserts it into dbo.orders", async () => {
        const captured = { inputs: new Map(), query: "" };
        class FakeRequest {
            input(name, _type, value) {
                captured.inputs.set(name, value);
                return this;
            }
            async query(queryText) {
                captured.query = queryText;
                return { recordset: [{ id: "order-1", branch_id: captured.inputs.get("branch_id") }] };
            }
        }

        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Request", FakeRequest);

        const created = await orderModel.create({ id: "order-1", userId: "user-1", branchId: 23, total: 100 });

        assert.equal(captured.inputs.get("branch_id"), 23);
        assert.match(captured.query, /INSERT INTO dbo\.orders\s*\([^)]*branch_id/);
        assert.match(captured.query, /VALUES\s*\([^)]*@branch_id/);
        assert.equal(created.branch_id, 23);
    });
});
