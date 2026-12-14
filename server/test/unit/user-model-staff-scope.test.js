const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: Employee database branch scope flags", () => {
    it("accepts an active Employee row with SQL Server boolean BIT values and rejects a blocked one", async () => {
        let row = {
            id: "employee-1",
            role: "Employee",
            branch_id: 17,
            isDelete: false,
            isVerified: true,
            branchIsActive: true,
            branchIsDelete: false
        };
        const fakePool = {
            request() {
                return {
                    input() { return this; },
                    async query() { return { recordset: [row] }; }
                };
            }
        };
        stubs.stub(sql, "connect", async () => fakePool);

        assert.equal(await userModel.findStaffScope("employee-1", "Employee"), row);
        row = { ...row, isDelete: true };
        assert.equal(await userModel.findStaffScope("employee-1", "Employee"), null);
        row = { ...row, isDelete: false, branchIsDelete: null };
        assert.equal(await userModel.findStaffScope("employee-1", "Employee"), null);
    });
});
