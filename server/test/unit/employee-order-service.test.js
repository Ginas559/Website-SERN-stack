const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderService = require("../../src/services/orderService");
const userModel = require("../../src/models/userModel");
const orderModel = require("../../src/models/orderModel");
const orderItemModel = require("../../src/models/orderItemModel");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: Employee branch-scoped orders", () => {
    it("derives the branch from the authenticated Employee and ignores a supplied branchId", async () => {
        let received;
        stubs.stub(userModel, "findStaffScope", async (employeeId, role) => {
            assert.equal(employeeId, "employee-1");
            assert.equal(role, "Employee");
            return { id: employeeId, role, branch_id: 17 };
        });
        stubs.stub(orderModel, "findForEmployee", async (...args) => {
            received = args;
            return { orders: [], total: 0, page: 2, limit: 5, totalPages: 0 };
        });
        stubs.stub(orderItemModel, "findByOrderIds", async () => []);

        const result = await orderService.getEmployeeOrders("employee-1", {
            page: "2", limit: "5", status: "1", branchId: 999
        });

        assert.deepEqual(received, ["employee-1", 17, { page: 2, limit: 5, status: 1 }]);
        assert.deepEqual(result.orders, []);
        assert.equal(result.total, 0);
    });

    it("fails closed when the Employee has no verified active branch scope", async () => {
        let queriedOrders = false;
        stubs.stub(userModel, "findStaffScope", async () => null);
        stubs.stub(orderModel, "findForEmployee", async () => { queriedOrders = true; return { orders: [] }; });

        await assert.rejects(
            () => orderService.getEmployeeOrders("employee-1"),
            (error) => error.statusCode === 403
        );
        assert.equal(queriedOrders, false);
    });

    it("rejects Employee cancellation of paid VNPAY orders before any mutation", async () => {
        const order = {
            id: "order-vnpay-paid",
            user_id: "customer-1",
            branch_id: 17,
            status: 1,
            payment_method: "VNPAY",
            items: [{ book_id: 7, quantity: 1 }]
        };
        let mutationCalled = false;
        stubs.stub(orderModel, "findById", async () => order);
        stubs.stub(orderModel, "updateStatus", async () => { mutationCalled = true; });

        await assert.rejects(
            () => orderService.updateOrderStatus(order.id, 4, {
                currentStatus: 1,
                actorRole: "Employee",
                actorId: "employee-1"
            }),
            (error) => error.statusCode === 403 && error.code === "EMPLOYEE_VNPAY_CANCELLATION_FORBIDDEN"
        );
        assert.equal(mutationCalled, false);
    });
});
