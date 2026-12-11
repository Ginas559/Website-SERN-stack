const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const branchModel = require("../../src/models/branchModel");
const branchService = require("../../src/services/branchService");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: branch staff roster", () => {
    it("counts only active staff and separates verified from pending Managers", async () => {
        let queryText;
        stubs.stub(sql, "connect", async () => ({
            request: () => ({
                async query(query) {
                    queryText = query;
                    return {
                        recordset: [
                            { branchId: 1, verifiedManagers: 1, pendingManagers: 0, employees: 2, shippers: 3, managerName: "Tuan Anh" }
                        ]
                    };
                }
            })
        }));

        const roster = await branchModel.findStaffRoster();

        assert.equal(roster.length, 1);
        assert.match(queryText, /u\.role = 'Manager' AND u\.isVerified = 1 AND u\.isDelete = 0 THEN 1 END\) AS verifiedManagers/);
        assert.match(queryText, /u\.role = 'Manager' AND u\.isVerified = 0 AND u\.isDelete = 0 THEN 1 END\) AS pendingManagers/);
        assert.match(queryText, /LEFT JOIN dbo\.Users AS u ON u\.branch_id = b\.id/);
        assert.match(queryText, /WHERE b\.isDelete = 0/);
    });

    it("attaches staff counts to each branch and defaults a missing roster row to zeros", async () => {
        stubs.stub(branchModel, "findAll", async () => ([
            { id: 1, code: "CN01", name: "Chi nhánh Chính" },
            { id: 5, code: "CN03", name: "Chi nhánh Quận 7" }
        ]));
        stubs.stub(branchModel, "findStaffRoster", async () => ([
            { branchId: 1, verifiedManagers: 1, pendingManagers: 0, employees: 2, shippers: 3, managerName: "Tuan Anh" },
            { branchId: 5, verifiedManagers: 0, pendingManagers: 1, employees: 0, shippers: 0, managerName: null }
        ]));

        const branches = await branchService.adminGetAllBranches();

        assert.deepEqual(branches[0].staff, {
            verifiedManagers: 1,
            pendingManagers: 0,
            employees: 2,
            shippers: 3,
            managerName: "Tuan Anh"
        });
        assert.equal(branches[1].staff.pendingManagers, 1);
        assert.equal(branches[1].staff.managerName, null);
    });

    it("returns zeroed staff when a branch has no roster row at all", async () => {
        stubs.stub(branchModel, "findAll", async () => ([{ id: 9, code: "CN99", name: "Chi nhánh mới" }]));
        stubs.stub(branchModel, "findStaffRoster", async () => ([]));

        const branches = await branchService.adminGetAllBranches();

        assert.deepEqual(branches[0].staff, {
            verifiedManagers: 0,
            pendingManagers: 0,
            employees: 0,
            shippers: 0,
            managerName: null
        });
    });
});
