const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const orderService = require("../../src/services/orderService");
const auditLogService = require("../../src/services/auditLogService");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function accessToken(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@example.com`, role });
}

describe("API: Employee branch-scoped orders", () => {
    it("restricts the branch order list and ignores client branchId", async () => {
        let received;
        stubs.stub(userModel, "findStatusById", async (id) => ({ id, role: id === "employee" ? "Employee" : "Customer", isDelete: 0, isVerified: 1 }));
        stubs.stub(orderService, "getEmployeeOrders", async (...args) => {
            received = args;
            return { orders: [], total: 0, page: 1, limit: 10, totalPages: 0 };
        });

        const denied = await request(app).get("/api/orders/staff").set("Authorization", `Bearer ${accessToken("customer", "Employee")}`);
        assert.equal(denied.status, 403);

        const response = await request(app)
            .get("/api/orders/staff?page=1&limit=10&branchId=999")
            .set("Authorization", `Bearer ${accessToken("employee", "Employee")}`);
        assert.equal(response.status, 200);
        assert.deepEqual(received, ["employee", { page: "1", limit: "10", status: undefined }]);
    });

    it("passes only the JWT Employee ID to the status service, never a client branch ID", async () => {
        let received;
        stubs.stub(userModel, "findStatusById", async (id) => ({ id, role: "Employee", isDelete: 0, isVerified: 1 }));
        stubs.stub(orderService, "getOrderDetails", async () => ({ id: "order-1", status: 0 }));
        stubs.stub(orderService, "updateOrderStatus", async (...args) => {
            received = args;
            return { id: "order-1", status: 1 };
        });
        stubs.stub(auditLogService, "recordBestEffort", async () => null);

        const response = await request(app)
            .patch("/api/orders/staff/2fdb7171-1b32-4b1c-9459-ecbe470d2e03/status")
            .set("Authorization", `Bearer ${accessToken("employee", "Employee")}`)
            .send({ status: 1, currentStatus: 0, branchId: 999 });

        assert.equal(response.status, 200);
        assert.deepEqual(received, [
            "2fdb7171-1b32-4b1c-9459-ecbe470d2e03",
            1,
            { currentStatus: 0, note: undefined, actorRole: "Employee", actorId: "employee" }
        ]);
    });
});
