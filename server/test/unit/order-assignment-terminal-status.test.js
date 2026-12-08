const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const { TERMINAL_ASSIGNMENT_STATUSES } = require("../../src/constants/orderAssignmentStatuses");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: shared terminal assignment statuses", () => {
    it("uses the same terminal status parameters for shipper transfer and branch deletion checks", async () => {
        const queries = [];
        class FakeRequest {
            constructor() { this.inputs = new Map(); }
            input(name, _type, value) { this.inputs.set(name, value); return this; }
            async query(queryText) {
                queries.push({ queryText, inputs: new Map(this.inputs) });
                return { recordset: [{ id: "assignment-1", status: "ASSIGNED" }] };
            }
        }
        stubs.stub(sql, "Request", FakeRequest);

        await orderAssignmentModel.findUnfinishedByShipperId("shipper-1", {});
        await orderAssignmentModel.findUnfinishedByBranchId(9, {});

        assert.equal(queries.length, 2);
        for (const { queryText, inputs } of queries) {
            assert.match(queryText, /status NOT IN \(@terminalStatus0, @terminalStatus1, @terminalStatus2\)/);
            assert.deepEqual(
                [inputs.get("terminalStatus0"), inputs.get("terminalStatus1"), inputs.get("terminalStatus2")],
                TERMINAL_ASSIGNMENT_STATUSES
            );
        }
        assert.match(queries[1].queryText, /o\.branch_id = @branchId/);
        assert.equal(queries[1].inputs.get("branchId"), 9);
    });
});
