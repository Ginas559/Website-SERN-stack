const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const userService = require("../../src/services/userService");
const userModel = require("../../src/models/userModel");
const branchModel = require("../../src/models/branchModel");
const chatEventPublisher = require("../../src/realtime/chatEventPublisher");
const { sql } = require("../../src/config/connectDB");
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

    it("moves the destination and source Manager records in unique-index-safe order", async () => {
        const transactionState = { committed: false, rolledBack: false };
        let revokedSocketUsers = [];
        let revokedAfterCommit = false;
        const staff = new Map([
            ["moving-manager", { id: "moving-manager", role: "Manager", branch_id: 1, isDelete: false, isVerified: true }],
            ["source-employee", { id: "source-employee", role: "Employee", branch_id: 1, isDelete: false, isVerified: true }],
            ["destination-manager", { id: "destination-manager", role: "Manager", branch_id: 2, isDelete: false, isVerified: true }]
        ]);
        const updateCalls = [];

        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }

        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => ({
            ...staff.get("moving-manager")
        }));
        stubs.stub(userModel, "findStaffByIdForUpdate", async (id) => ({ ...staff.get(id) }));
        stubs.stub(userModel, "updateStaffAssignment", async (id, assignment) => {
            const conflictingManager = [...staff.values()].find((candidate) => candidate.id !== id
                && candidate.role === "Manager" && Number(candidate.isDelete) === 0
                && Number(candidate.branch_id) === Number(assignment.branchId));
            if (assignment.role === "Manager" && conflictingManager) {
                throw new Error("UX_users_one_live_manager_per_branch");
            }
            Object.assign(staff.get(id), { role: assignment.role, branch_id: assignment.branchId });
            updateCalls.push({ id, ...assignment });
            return { ...staff.get(id) };
        });
        stubs.stub(branchModel, "findByIdForUpdate", async (id) => ({
            id,
            code: `BR-${id}`,
            is_active: true,
            isDelete: false
        }));
        stubs.stub(branchModel, "countVerifiedManagers", async (branchId) => [...staff.values()]
            .filter((member) => member.role === "Manager" && Number(member.isDelete) === 0
                && Number(member.isVerified) === 1 && Number(member.branch_id) === Number(branchId)).length);
        stubs.stub(chatEventPublisher, "revokeUserSockets", (userIds) => {
            revokedSocketUsers = userIds;
            revokedAfterCommit = transactionState.committed;
        });

        const transferred = await userService.transferStaffBranch("moving-manager", {
            branchId: 2,
            reason: "Manager rotation",
            sourceReplacementManagerId: "source-employee",
            destinationManagerId: "destination-manager"
        }, "admin-id");

        assert.deepEqual(updateCalls.map(({ id, role, branchId }) => ({ id, role, branchId })), [
            { id: "destination-manager", role: "Employee", branchId: 2 },
            { id: "moving-manager", role: "Manager", branchId: 2 },
            { id: "source-employee", role: "Manager", branchId: 1 }
        ]);
        assert.equal(transferred.role, "Manager");
        assert.equal(transactionState.committed, true);
        assert.equal(transactionState.rolledBack, false);
        assert.deepEqual(revokedSocketUsers.sort(), [
            "destination-manager",
            "moving-manager",
            "source-employee"
        ]);
        assert.equal(revokedAfterCommit, true);
    });

    it("accepts boolean BIT values when changing an Employee role", async () => {
        const transactionState = { committed: false };
        let revokedSocketUsers = [];
        let revokedAfterCommit = false;
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() {}
        }
        const employee = { id: "employee-1", role: "Employee", branch_id: 1, isDelete: false, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => employee);
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => employee);
        stubs.stub(userModel, "updateStaffAssignment", async (id, assignment) => ({ id, ...assignment }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchModel, "countVerifiedManagers", async () => 1);
        stubs.stub(chatEventPublisher, "revokeUserSockets", (userIds) => {
            revokedSocketUsers = userIds;
            revokedAfterCommit = transactionState.committed;
        });

        const updated = await userService.changeStaffRole("employee-1", { role: "Shipper", reason: "Role update" }, "admin-id");

        assert.equal(updated.role, "Shipper");
        assert.equal(transactionState.committed, true);
        assert.deepEqual(revokedSocketUsers, ["employee-1"]);
        assert.equal(revokedAfterCommit, true);
    });

    it("accepts boolean BIT values when blocking an active Employee", async () => {
        const transactionState = { committed: false };
        const eventOrder = [];
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() {}
        }
        const employee = { id: "employee-1", role: "Employee", branch_id: 1, isDelete: false, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => employee);
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => employee);
        stubs.stub(userModel, "block", async () => ({ ...employee, isDelete: true }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(chatEventPublisher, "revokeUserSockets", (userIds) => {
            assert.equal(transactionState.committed, true);
            assert.deepEqual(userIds, ["employee-1"]);
            eventOrder.push("socket-revoke");
        });
        stubs.stub(userModel, "revokeUserRefreshTokens", async () => {
            eventOrder.push("refresh-revoke");
        });

        const blocked = await userService.blockUser("employee-1", {}, "admin-id");

        assert.equal(blocked.isDelete, true);
        assert.equal(transactionState.committed, true);
        assert.deepEqual(eventOrder, ["socket-revoke", "refresh-revoke"]);
    });

    it("does not revoke Socket.IO connections when a role update rolls back", async () => {
        const transactionState = { committed: false, rolledBack: false };
        let revokeCalls = 0;
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        const employee = { id: "employee-rollback", role: "Employee", branch_id: 1, isDelete: false, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => employee);
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => employee);
        stubs.stub(userModel, "updateStaffAssignment", async () => {
            throw new Error("assignment update failed");
        });
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(chatEventPublisher, "revokeUserSockets", () => { revokeCalls += 1; });

        await assert.rejects(
            () => userService.changeStaffRole("employee-rollback", {
                role: "Shipper",
                reason: "Role update"
            }, "admin-id"),
            /assignment update failed/
        );

        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
        assert.equal(revokeCalls, 0);
    });

    it("surfaces Socket.IO revocation failures after still revoking refresh tokens", async () => {
        const transactionState = { committed: false };
        let refreshTokensRevoked = false;
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() {}
        }
        const employee = { id: "employee-revoke-failure", role: "Employee", branch_id: 1, isDelete: false, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => employee);
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => employee);
        stubs.stub(userModel, "block", async () => ({ ...employee, isDelete: true }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(chatEventPublisher, "revokeUserSockets", () => {
            throw new Error("socket server unavailable");
        });
        stubs.stub(userModel, "revokeUserRefreshTokens", async () => {
            refreshTokensRevoked = true;
        });

        await assert.rejects(
            () => userService.blockUser("employee-revoke-failure", {}, "admin-id"),
            /socket server unavailable/
        );

        assert.equal(transactionState.committed, true);
        assert.equal(refreshTokensRevoked, true);
    });

    it("accepts boolean BIT values when restoring a blocked Employee", async () => {
        const transactionState = { committed: false };
        let revokedAfterCommit = false;
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() {}
        }
        const employee = { id: "employee-1", role: "Employee", branch_id: 1, isDelete: false, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => ({ ...employee, isDelete: true }));
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => ({ ...employee, isDelete: true }));
        stubs.stub(userModel, "restore", async () => employee);
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(chatEventPublisher, "revokeUserSockets", (userIds) => {
            assert.deepEqual(userIds, ["employee-1"]);
            revokedAfterCommit = transactionState.committed;
        });

        const restored = await userService.restoreUser("employee-1");

        assert.equal(restored.isDelete, false);
        assert.equal(transactionState.committed, true);
        assert.equal(revokedAfterCommit, true);
    });

    it("does not revoke Socket.IO connections when restoring an account rolls back", async () => {
        const transactionState = { committed: false, rolledBack: false };
        let revokeCalls = 0;
        class FakeTransaction {
            async begin() {}
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        const employee = { id: "employee-restore-rollback", role: "Employee", branch_id: 1, isDelete: true, isVerified: true };
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(userModel, "findByIdAdmin", async () => employee);
        stubs.stub(userModel, "findStaffByIdForUpdate", async () => employee);
        stubs.stub(userModel, "restore", async () => {
            throw new Error("restore update failed");
        });
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(chatEventPublisher, "revokeUserSockets", () => { revokeCalls += 1; });

        await assert.rejects(
            () => userService.restoreUser("employee-restore-rollback"),
            /restore update failed/
        );

        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
        assert.equal(revokeCalls, 0);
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
