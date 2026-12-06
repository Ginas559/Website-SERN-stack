const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const userService = require("../../src/services/userService");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: Manager staff listing service", () => {
    it("passes only the authenticated Manager ID and validated filters to the model", async () => {
        let received;
        const expected = {
            users: [],
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 0
        };
        stubs.stub(userModel, "findAllForManager", async (managerId, filters) => {
            received = { managerId, filters };
            return expected;
        });

        const result = await userService.getManagerStaff("manager-1", {
            page: "1",
            limit: "10",
            search: "  employee  ",
            branchId: 999
        });

        assert.equal(result, expected);
        assert.deepEqual(received, {
            managerId: "manager-1",
            filters: { page: 1, limit: 10, search: "employee" }
        });
    });

    it("rejects a Manager without a valid database branch scope", async () => {
        stubs.stub(userModel, "findAllForManager", async () => null);

        await assert.rejects(
            () => userService.getManagerStaff("manager-unassigned"),
            (error) => error.statusCode === 403
                && error.message === "Tài khoản Manager chưa được gán chi nhánh hợp lệ."
        );
    });
});
