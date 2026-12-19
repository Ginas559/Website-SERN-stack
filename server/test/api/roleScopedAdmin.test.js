const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const userService = require("../../src/services/userService");
const branchService = require("../../src/services/branchService");
const branchInventoryService = require("../../src/services/branchInventoryService");
const orderService = require("../../src/services/orderService");
const orderAssignmentService = require("../../src/services/orderAssignmentService");
const auditLogService = require("../../src/services/auditLogService");
const statisticsService = require("../../src/services/statisticsService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

const MANAGER_BRANCH = 7;
const EMPLOYEE_BRANCH = 3;
const ORDER_ID = "2b1f6a9e-4c3d-4f5b-8a2c-9d7e1f3b5a70";
const SHIPPER_ID = "7c9e4d21-8b3f-4a6c-b5d0-e2f1a9c8b765";
const STAFF_ID = "5a4d3c2b-1e0f-4a5b-9c8d-7e6f5a4b3c2d";

function accessToken(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@example.com`, role });
}

function stubDbUser(id, role) {
    stubs.stub(userModel, "findStatusById", async () => ({
        id,
        role,
        isDelete: 0,
        isVerified: 1
    }));
}

function stubStaffScope(branchId) {
    stubs.stub(userModel, "findStaffScope", async (userId, expectedRole) => ({
        id: userId,
        role: expectedRole,
        branch_id: branchId,
        isVerified: 1,
        isDelete: 0,
        branchIsActive: 1,
        branchIsDelete: 0
    }));
}

function stubEmptyStaffScope() {
    stubs.stub(userModel, "findStaffScope", async () => null);
}

function stubAdminBranches() {
    stubs.stub(branchService, "adminGetAllBranches", async () => [
        { id: MANAGER_BRANCH, name: "CN Quan 7", staff: { employees: 2, shippers: 1 } },
        { id: MANAGER_BRANCH + 1, name: "CN Binh Tan", staff: { employees: 1, shippers: 0 } },
        { id: EMPLOYEE_BRANCH, name: "CN Thu Duc", staff: { employees: 3, shippers: 2 } }
    ]);
}

describe("KAN-203 API: Role-scoped admin access (Manager / Employee / Customer / Shipper)", () => {
    describe("Manager (branch 7)", () => {
        it("ep branchId thong ke ve chi nhanh cua chinh Manager, bo qua branchId client gui len", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            let captured = null;
            stubs.stub(statisticsService, "getDashboardSummary", async (filters) => {
                captured = filters;
                return { overview: {} };
            });

            const res = await request(app)
                .get("/api/admin/statistics/summary?timeRange=7days&branchId=99")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);

            assert.equal(res.status, 200);
            assert.equal(captured.branchId, MANAGER_BRANCH);
        });

        it("GET /api/admin/branches chi tra dung chi nhánh cua Manager", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            stubAdminBranches();

            const res = await request(app)
                .get("/api/admin/branches")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);

            assert.equal(res.status, 200);
            assert.deepEqual(res.body.data.map((branch) => branch.id), [MANAGER_BRANCH]);
        });

        it("GET /api/admin/branches/:id chan chi nhánh khac (403) va cho chi nhánh minh (200)", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            stubs.stub(branchService, "adminGetBranchById", async (id) => ({ id: Number(id), name: "CN" }));

            const own = await request(app)
                .get(`/api/admin/branches/${MANAGER_BRANCH}`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(own.status, 200);

            const other = await request(app)
                .get("/api/admin/branches/99")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(other.status, 403);
        });

        it("inventory: cho doc/ghi chi nhánh cua minh, chan 403 chi nhánh khac", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            stubs.stub(branchInventoryService, "getBranchInventory", async (branchId) => ({
                branchId: Number(branchId),
                items: []
            }));
            let updatedCall = null;
            stubs.stub(branchInventoryService, "updateBranchBookStock", async (branchId, bookId, quantity) => {
                updatedCall = { branchId: Number(branchId), bookId: Number(bookId), quantity };
                return { branch_id: Number(branchId), book_id: Number(bookId), quantity, total_quantity: quantity };
            });

            const ownGet = await request(app)
                .get(`/api/admin/branches/${MANAGER_BRANCH}/inventory`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(ownGet.status, 200);

            const ownPut = await request(app)
                .put(`/api/admin/branches/${MANAGER_BRANCH}/inventory/1`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ quantity: 5 });
            assert.equal(ownPut.status, 200);
            assert.deepEqual(updatedCall, { branchId: MANAGER_BRANCH, bookId: 1, quantity: 5 });

            const otherGet = await request(app)
                .get("/api/admin/branches/99/inventory")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(otherGet.status, 403);

            const otherPut = await request(app)
                .put("/api/admin/branches/99/inventory/1")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ quantity: 5 });
            assert.equal(otherPut.status, 403);
        });

        it("chan ghi chi nhánh: POST va DELETE /api/admin/branches tra 403", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);

            const created = await request(app)
                .post("/api/admin/branches")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ code: "CN-XX", name: "CN moi", address: "1 Le Loi", districtId: 1451 });
            assert.equal(created.status, 403);

            const deleted = await request(app)
                .delete("/api/admin/branches/1")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(deleted.status, 403);
        });

        it("ep branchId danh sach don hang admin ve chi nhanh cua Manager", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            let captured = null;
            stubs.stub(orderService, "getAllOrdersForAdmin", async (filters) => {
                captured = filters;
                return { orders: [], total: 0, page: 1, limit: 10, totalPages: 0 };
            });

            const res = await request(app)
                .get("/api/admin/orders?branchId=99")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);

            assert.equal(res.status, 200);
            assert.equal(captured.branchId, MANAGER_BRANCH);
        });

        it("doi trang thai don qua /admin/:id/status: chan don khac chi nhánh (403), cho don cung chi nhánh (200)", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            stubs.stub(auditLogService, "recordBestEffort", async () => {});
            let statusCall = null;
            stubs.stub(orderService, "updateOrderStatus", async (orderId, status, options) => {
                statusCall = { orderId, status, options };
                return { id: orderId, status };
            });

            stubs.stub(orderService, "getOrderDetails", async () => ({ id: ORDER_ID, branch_id: 99 }));
            const forbidden = await request(app)
                .patch(`/api/admin/orders/${ORDER_ID}/status`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ status: 1 });
            assert.equal(forbidden.status, 403);
            assert.equal(statusCall, null);

            stubs.stub(orderService, "getOrderDetails", async () => ({ id: ORDER_ID, branch_id: MANAGER_BRANCH }));
            const allowed = await request(app)
                .patch(`/api/admin/orders/${ORDER_ID}/status`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ status: 1 });
            assert.equal(allowed.status, 200);
            assert.equal(statusCall.options.actorRole, "Manager");
            assert.equal(statusCall.options.actorId, "mgr-1");
        });

        it("assign-shipper: chan don khac chi nhánh (403), cho don cung chi nhánh (201)", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            stubs.stub(auditLogService, "recordBestEffort", async () => {});
            let assignCalls = 0;
            stubs.stub(orderAssignmentService, "assignInternalOrderToShipper", async () => {
                assignCalls += 1;
                return { id: 1 };
            });

            stubs.stub(orderService, "getOrderDetails", async () => ({ id: ORDER_ID, branch_id: 99 }));
            const forbidden = await request(app)
                .post(`/api/admin/orders/${ORDER_ID}/assign-shipper`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ shipperId: SHIPPER_ID });
            assert.equal(forbidden.status, 403);
            assert.equal(assignCalls, 0);

            stubs.stub(orderService, "getOrderDetails", async () => ({ id: ORDER_ID, branch_id: MANAGER_BRANCH }));
            const allowed = await request(app)
                .post(`/api/admin/orders/${ORDER_ID}/assign-shipper`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ shipperId: SHIPPER_ID });
            assert.equal(allowed.status, 201);
            assert.equal(assignCalls, 1);
        });

        it("GET /api/admin/users ep branchId cua Manager va gioi han role Employee/Shipper", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);
            const calls = [];
            stubs.stub(userService, "getAdminUsers", async (query) => {
                calls.push(query);
                return { users: [], total: 0, page: 1, limit: 10, totalPages: 0 };
            });

            const noRole = await request(app)
                .get("/api/admin/users?branchId=99")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(noRole.status, 200);
            assert.equal(calls[0].branchId, MANAGER_BRANCH);
            assert.deepEqual(calls[0].role, ["Employee", "Shipper"]);

            const badRole = await request(app)
                .get("/api/admin/users?role=Admin")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(badRole.status, 200);
            assert.equal(calls[1].branchId, MANAGER_BRANCH);
            assert.deepEqual(calls[1].role, ["Employee", "Shipper"]);

            const shipperRole = await request(app)
                .get("/api/admin/users?role=shipper")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(shipperRole.status, 200);
            assert.equal(calls[2].branchId, MANAGER_BRANCH);
            assert.equal(calls[2].role, "Shipper");
        });

        it("GET /api/admin/users/:id: chi xem duoc Employee/Shipper cung chi nhánh", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);

            stubs.stub(userService, "getAdminUserById", async () => ({
                id: STAFF_ID,
                role: "Employee",
                branch_id: MANAGER_BRANCH
            }));
            const own = await request(app)
                .get(`/api/admin/users/${STAFF_ID}`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(own.status, 200);

            stubs.stub(userService, "getAdminUserById", async () => ({
                id: STAFF_ID,
                role: "Employee",
                branch_id: 99
            }));
            const otherBranch = await request(app)
                .get(`/api/admin/users/${STAFF_ID}`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(otherBranch.status, 403);

            stubs.stub(userService, "getAdminUserById", async () => ({
                id: STAFF_ID,
                role: "Manager",
                branch_id: MANAGER_BRANCH
            }));
            const otherManager = await request(app)
                .get(`/api/admin/users/${STAFF_ID}`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`);
            assert.equal(otherManager.status, 403);
        });

        it("chan thao tac ghi nhan su: POST /staff va PATCH /:id/block tra 403", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);

            const created = await request(app)
                .post("/api/admin/users/staff")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ role: "Employee", branchId: MANAGER_BRANCH });
            assert.equal(created.status, 403);

            const blocked = await request(app)
                .patch(`/api/admin/users/${STAFF_ID}/block`)
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)
                .send({ blockReason: "test" });
            assert.equal(blocked.status, 403);
        });

        it("chan route Admin-only: statistics/promotions, books, audit-logs tra 403", async () => {
            stubDbUser("mgr-1", "Manager");
            stubStaffScope(MANAGER_BRANCH);

            assert.equal((await request(app)
                .get("/api/admin/statistics/promotions")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)).status, 403);
            assert.equal((await request(app)
                .get("/api/admin/books")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)).status, 403);
            assert.equal((await request(app)
                .get("/api/admin/audit-logs")
                .set("Authorization", `Bearer ${accessToken("mgr-1", "Manager")}`)).status, 403);
        });

        it("Manager chua duoc gan chi nhánh bi chan 403 tren route co scope", async () => {
            stubDbUser("mgr-nobranch", "Manager");
            stubEmptyStaffScope();
            stubAdminBranches();

            const res = await request(app)
                .get("/api/admin/branches")
                .set("Authorization", `Bearer ${accessToken("mgr-nobranch", "Manager")}`);
            assert.equal(res.status, 403);
        });
    });

    describe("Employee (branch 3)", () => {
        it("ep branchId danh sach don hang admin ve chi nhanh cua Employee", async () => {
            stubDbUser("emp-1", "Employee");
            stubStaffScope(EMPLOYEE_BRANCH);
            let captured = null;
            stubs.stub(orderService, "getAllOrdersForAdmin", async (filters) => {
                captured = filters;
                return { orders: [], total: 0, page: 1, limit: 10, totalPages: 0 };
            });

            const res = await request(app)
                .get("/api/admin/orders?branchId=99")
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`);

            assert.equal(res.status, 200);
            assert.equal(captured.branchId, EMPLOYEE_BRANCH);
        });

        it("doi trang thai don trong chi nhánh van giu actorRole Employee de bao toan guard VNPAY", async () => {
            stubDbUser("emp-1", "Employee");
            stubStaffScope(EMPLOYEE_BRANCH);
            stubs.stub(orderService, "getOrderDetails", async () => ({ id: ORDER_ID, branch_id: EMPLOYEE_BRANCH }));
            stubs.stub(auditLogService, "recordBestEffort", async () => {});
            let statusCall = null;
            stubs.stub(orderService, "updateOrderStatus", async (orderId, status, options) => {
                statusCall = { orderId, status, options };
                return { id: orderId, status };
            });

            const res = await request(app)
                .patch(`/api/admin/orders/${ORDER_ID}/status`)
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`)
                .send({ status: 1 });

            assert.equal(res.status, 200);
            assert.equal(statusCall.options.actorRole, "Employee");
            assert.equal(statusCall.options.actorId, "emp-1");
        });

        it("doc chi nhánh va inventory cua chi nhánh minh tra 200", async () => {
            stubDbUser("emp-1", "Employee");
            stubStaffScope(EMPLOYEE_BRANCH);
            stubAdminBranches();
            stubs.stub(branchInventoryService, "getBranchInventory", async (branchId) => ({
                branchId: Number(branchId),
                items: []
            }));

            const list = await request(app)
                .get("/api/admin/branches")
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`);
            assert.equal(list.status, 200);
            assert.deepEqual(list.body.data.map((branch) => branch.id), [EMPLOYEE_BRANCH]);

            const inventory = await request(app)
                .get(`/api/admin/branches/${EMPLOYEE_BRANCH}/inventory`)
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`);
            assert.equal(inventory.status, 200);
        });

        it("PUT inventory bi chan 403 (Employee khong duoc sua ton kho)", async () => {
            stubDbUser("emp-1", "Employee");
            stubStaffScope(EMPLOYEE_BRANCH);

            const res = await request(app)
                .put(`/api/admin/branches/${EMPLOYEE_BRANCH}/inventory/1`)
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`)
                .send({ quantity: 5 });
            assert.equal(res.status, 403);
        });

        it("chan assign-shipper, statistics/summary va admin users: tat ca 403", async () => {
            stubDbUser("emp-1", "Employee");
            stubStaffScope(EMPLOYEE_BRANCH);

            assert.equal((await request(app)
                .post(`/api/admin/orders/${ORDER_ID}/assign-shipper`)
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`)
                .send({ shipperId: SHIPPER_ID })).status, 403);
            assert.equal((await request(app)
                .get("/api/admin/statistics/summary")
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`)).status, 403);
            assert.equal((await request(app)
                .get("/api/admin/users")
                .set("Authorization", `Bearer ${accessToken("emp-1", "Employee")}`)).status, 403);
        });
    });

    describe("Customer va Shipper", () => {
        for (const role of ["Customer", "Shipper"]) {
            it(`${role} bi chan 403 tren toan bo route /api/admin da mo mong`, async () => {
                stubDbUser(`${role.toLowerCase()}-1`, role);
                const token = accessToken(`${role.toLowerCase()}-1`, role);

                const routes = [
                    ["get", "/api/admin/statistics/summary"],
                    ["get", "/api/admin/statistics/overview"],
                    ["get", "/api/admin/branches"],
                    ["get", `/api/admin/branches/${MANAGER_BRANCH}/inventory`],
                    ["get", "/api/admin/orders"],
                    ["get", "/api/admin/users"],
                    ["patch", `/api/admin/orders/${ORDER_ID}/status`]
                ];
                for (const [method, route] of routes) {
                    const req = request(app)[method](route).set("Authorization", `Bearer ${token}`);
                    if (method === "patch") req.send({ status: 1 });
                    const res = await req;
                    assert.equal(res.status, 403, `Expected 403 for ${role} on ${route}, got ${res.status}`);
                }
            });
        }
    });
});
