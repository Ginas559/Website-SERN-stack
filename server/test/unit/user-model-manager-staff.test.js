const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: Manager staff listing model", () => {
    it("derives branch scope from Manager ID and applies safe filters and pagination in SQL", async () => {
        let queryText;
        let inputs;
        let rows = [
            {
                managerBranchId: 7,
                managerBranchName: 'Chi nhánh Test',
                managerBranchCode: 'CNTEST',
                total: 2,
                id: "employee-1",
                username: "staff_employee-1",
                full_name: "Employee One",
                email: "employee@example.com",
                phone_number: "0900000000",
                role: "Employee",
                isVerified: 0,
                createdAt: new Date("2026-01-01"),
                updatedAt: new Date("2026-01-01")
            },
            {
                managerBranchId: 7,
                total: 2,
                id: "shipper-1",
                username: "staff_shipper-1",
                full_name: "Shipper One",
                email: "shipper@example.com",
                phone_number: "0900000001",
                role: "Shipper",
                isVerified: 1,
                createdAt: new Date("2026-01-02"),
                updatedAt: new Date("2026-01-02")
            }
        ];
        const fakePool = {
            request() {
                return {
                    parameters: {},
                    input(name, type, value) {
                        this.parameters[name] = { type, value };
                        return this;
                    },
                    async query(query) {
                        queryText = query;
                        inputs = this.parameters;
                        return { recordset: rows };
                    }
                };
            }
        };
        stubs.stub(sql, "connect", async () => fakePool);

        const result = await userModel.findAllForManager("manager-1", {
            page: 2,
            limit: 1,
            search: " employee "
        });

        assert.equal(inputs.managerId.value, "manager-1");
        assert.equal(inputs.search.value, "%employee%");
        assert.equal(inputs.offset.value, 1);
        assert.equal(inputs.limit.value, 1);
        assert.match(queryText, /manager\.id = @managerId/);
        assert.match(queryText, /manager\.role = 'Manager'/);
        assert.match(queryText, /branch\.is_active = 1/);
        assert.match(queryText, /branch\.isDelete = 0/);
        assert.match(queryText, /scope\.branch_id = staff\.branch_id/);
        assert.match(queryText, /staff\.role IN \('Employee', 'Shipper'\)/);
        assert.match(queryText, /staff\.isDelete = 0/);
        assert.match(queryText, /@search IS NULL/);
        assert.doesNotMatch(queryText, /staff\.isVerified\s*=/);
        assert.match(queryText, /SELECT COUNT\(\*\) AS total\s+FROM FilteredStaff/);
        assert.match(queryText, /OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY/);
        assert.match(queryText, /ORDER BY staff\.createdAt DESC, staff\.id DESC/);
        assert.doesNotMatch(queryText, /SELECT\s+\*/i);
        assert.doesNotMatch(queryText, /\b(password|cccd|otp|token)\b/i);
        assert.deepEqual(result.users.map(({ role }) => role), ["Employee", "Shipper"]);
        assert.equal(result.total, 2);
        assert.equal(result.page, 2);
        assert.equal(result.limit, 1);
        assert.equal(result.totalPages, 2);
        assert.deepEqual(result.branch, { id: 7, name: 'Chi nhánh Test', code: 'CNTEST' });
        assert.match(queryText, /scope.branchName AS managerBranchName/);
        assert.equal(Object.prototype.hasOwnProperty.call(result.users[0], "branch_id"), false);

        rows = [{
            managerBranchId: 7,
            managerBranchName: 'Chi nhánh Test',
            managerBranchCode: 'CNTEST',
            total: 0,
            id: null,
            username: null,
            full_name: null,
            email: null,
            phone_number: null,
            role: null,
            isVerified: null,
            createdAt: null,
            updatedAt: null
        }];
        const emptyResult = await userModel.findAllForManager("manager-1");
        assert.deepEqual(emptyResult, {
            branch: { id: 7, name: 'Chi nhánh Test', code: 'CNTEST' },
            users: [],
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 0
        });

        rows = [];
        assert.equal(await userModel.findAllForManager("manager-unassigned"), null);
    });
});
