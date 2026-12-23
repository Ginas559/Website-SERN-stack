const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderService = require("../../src/services/orderService");
const cartModel = require("../../src/models/cartModel");
const orderModel = require("../../src/models/orderModel");
const branchModel = require("../../src/models/branchModel");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const orderItemModel = require("../../src/models/orderItemModel");
const bookModel = require("../../src/models/bookModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const ghnService = require("../../src/services/ghnService");

const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function stubValidGhnOrderFlow({ transactionState, failOnStockDeduction = false, failDatabaseConnect = false, failOnCommit = false, branchInactiveAfterPreflight = false }) {
    const cancelledGhnCodes = [];
    const stockCalls = [];
    const createdOrderData = {};
    let orderCreated = false;

    class FakeTransaction {
        async begin() {
            transactionState.began = true;
        }
        async commit() {
            if (failOnCommit) throw new Error("SQL commit outcome unknown");
            transactionState.committed = true;
        }
        async rollback() {
            transactionState.rolledBack = true;
        }
    }
    class FakeRequest {
        input() { return this; }
        async query() { return { recordset: [] }; }
    }

    stubs.stub(sql, "Transaction", FakeTransaction);
    stubs.stub(sql, "Request", FakeRequest);
    stubs.stub(sql, "connect", async () => {
        if (failDatabaseConnect) throw new Error("database unavailable");
        return {};
    });
    stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
    stubs.stub(branchModel, "findByIdForUpdate", async () => ({
        id: 1,
        code: "CN01",
        name: "Chi nhánh chính",
        address: "1 Võ Văn Ngân, TP. Thủ Đức, TP. Hồ Chí Minh",
        phone: "0900000000",
        district_name: "TP. Thủ Đức",
        province_name: "TP. Hồ Chí Minh",
        is_active: !branchInactiveAfterPreflight,
        isDelete: false
    }));
    if (!failDatabaseConnect) {
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async (branchId, bookIds) => {
            stockCalls.push({ type: "preflight", branchId, bookIds });
            return new Map(bookIds.map((bookId) => [Number(bookId), 5]));
        });
    }
    stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-rollback-1" }));
    stubs.stub(cartModel, "getCartDetails", async () => [{
        book_id: 1,
        title: "Book A",
        price: 100000,
        discount: 0,
        stock_quantity: 5,
        quantity: 1,
        book_is_deleted: 0,
        flash_sale_discount: null,
        flash_sale_starts_at: null,
        flash_sale_ends_at: null,
        flash_sale_is_deleted: null
    }]);
    stubs.stub(ghnService, "calculateShippingFee", async () => ({
        shippingFee: 20000,
        deliveryType: "GHN",
        deliveryProvider: "GHN Express"
    }));
    stubs.stub(ghnService, "createShippingOrder", async () => ({ order_code: "GHN-ROLLBACK-001" }));
    stubs.stub(ghnService, "cancelShippingOrder", async (code) => {
        cancelledGhnCodes.push(code);
        return { order_code: code };
    });
    stubs.stub(orderModel, "create", async (data) => {
        orderCreated = true;
        Object.assign(createdOrderData, data);
        return { id: data.id, total: data.total };
    });
    stubs.stub(orderItemModel, "createMany", async (_orderId, items) => items);
    stubs.stub(branchInventoryModel, "deductStock", async (_transaction, branchId, bookId, quantity) => {
        stockCalls.push({ type: "deduct", branchId, bookId, quantity });
        if (failOnStockDeduction) throw new Error("simulated concurrent branch stock depletion");
        return true;
    });

    return { cancelledGhnCodes, stockCalls, createdOrderData, wasOrderCreated: () => orderCreated };
}

const orderPayload = {
    branchId: 1,
    receiverName: "Nguyen Van A",
    phone: "0901234567",
    address: "1 Vo Van Ngan, Thu Duc",
    paymentMethod: "COD",
    toDistrictId: 1451,
    toWardCode: "20901",
    provinceId: 201,
    items: [{ bookId: 1, quantity: 1, expectedUnitPrice: 100000 }]
};

describe("Integration: compensate GHN shipment when order persistence fails", () => {
    it("aborts before GHN shipping creation when reading branch stock fails", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const { cancelledGhnCodes } = stubValidGhnOrderFlow({
            transactionState,
            failDatabaseConnect: true
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", orderPayload),
            /database unavailable/
        );

        assert.equal(transactionState.began, false);
        assert.deepEqual(cancelledGhnCodes, []);
    });

    it("uses the selected branch for stock validation and transactional deduction", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const { stockCalls, createdOrderData } = stubValidGhnOrderFlow({ transactionState });

        await orderService.createOrderFromCart("user-1", orderPayload);

        assert.equal(createdOrderData.ghnInfo.branchInventoryDeducted, true);
        assert.deepEqual(createdOrderData.ghnInfo.branchSnapshot, {
            id: 1,
            code: "CN01",
            name: "Chi nhánh chính",
            address: "1 Võ Văn Ngân, TP. Thủ Đức, TP. Hồ Chí Minh",
            phone: "0900000000",
            districtName: "TP. Thủ Đức",
            provinceName: "TP. Hồ Chí Minh",
            lat: null,
            lng: null
        });
        assert.deepEqual(stockCalls, [
            { type: "preflight", branchId: 1, bookIds: [1] },
            { type: "deduct", branchId: 1, bookId: 1, quantity: 1 }
        ]);
        assert.equal(transactionState.committed, true);
    });

    it("cancels an already-created shipment when SQL order writes roll back", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const { cancelledGhnCodes } = stubValidGhnOrderFlow({
            transactionState,
            failOnStockDeduction: true
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", orderPayload),
            /simulated concurrent branch stock depletion/
        );

        assert.equal(transactionState.began, true);
        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
        assert.deepEqual(cancelledGhnCodes, ["GHN-ROLLBACK-001"]);
    });

    it("leaves the shipment for reconciliation when SQL commit outcome is uncertain", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const logEntries = [];
        stubs.stub(console, "error", (...args) => logEntries.push(args));
        const { cancelledGhnCodes } = stubValidGhnOrderFlow({
            transactionState,
            failOnCommit: true
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", orderPayload),
            /SQL commit outcome unknown/
        );

        assert.equal(transactionState.began, true);
        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
        assert.deepEqual(cancelledGhnCodes, []);
        assert.match(logEntries[0][0], /requires reconciliation/i);
    });

    it("rechecks branch activity under the order transaction and cancels GHN if it changed", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const { cancelledGhnCodes, wasOrderCreated } = stubValidGhnOrderFlow({
            transactionState,
            branchInactiveAfterPreflight: true
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", orderPayload),
            (error) => error.code === "BRANCH_NOT_AVAILABLE" && error.statusCode === 409
        );

        assert.equal(transactionState.began, true);
        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
        assert.equal(wasOrderCreated(), false);
        assert.deepEqual(cancelledGhnCodes, ["GHN-ROLLBACK-001"]);
    });
});

describe("Integration: branch inventory cancellation", () => {
    it("restores stock to the order's original branch within the cancellation transaction", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const restoreCalls = [];
        class FakeTransaction {
            async begin() { transactionState.began = true; }
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }
        const order = {
            id: "order-cancel-1",
            user_id: "user-1",
            branch_id: 9,
            status: 0,
            payment_method: "COD",
            items: [{ book_id: 2, quantity: 3 }],
            ghn_info: "{\"branchInventoryDeducted\":true}",
            ghn_code: null,
            discount: null,
            shipping_discount: null
        };
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(orderModel, "findById", async () => order);
        stubs.stub(branchInventoryModel, "lockBranchForStockRestore", async (transaction, branchId) => {
            assert.ok(transaction instanceof FakeTransaction);
            assert.equal(branchId, 9);
        });
        stubs.stub(orderAssignmentModel, "cancelActiveByOrderId", async () => ({ blocked: false }));
        stubs.stub(orderModel, "updateStatus", async (_id, _nextStatus, _expectedStatus, transaction) => {
            assert.ok(transaction instanceof FakeTransaction);
            return { ...order, status: 4 };
        });
        stubs.stub(branchInventoryModel, "restoreStock", async (transaction, branchId, bookId, quantity) => {
            assert.ok(transaction instanceof FakeTransaction);
            restoreCalls.push({ branchId, bookId, quantity });
        });

        await orderService.cancelOrder(order.id, "user-1");

        assert.deepEqual(restoreCalls, [{ branchId: 9, bookId: 2, quantity: 3 }]);
        assert.equal(transactionState.began, true);
        assert.equal(transactionState.committed, true);
        assert.equal(transactionState.rolledBack, false);
    });

    it("restores branch stock to inventory_branch_id when it differs from the processing branch", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const restoreCalls = [];
        class FakeTransaction {
            async begin() { transactionState.began = true; }
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }
        const order = {
            id: "order-cancel-inventory-branch",
            user_id: "user-1",
            branch_id: 9,
            inventory_branch_id: 12,
            status: 0,
            payment_method: "COD",
            items: [{ book_id: 2, quantity: 1 }],
            ghn_info: "{}",
            ghn_code: null,
            discount: null,
            shipping_discount: null
        };
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(orderModel, "findById", async () => order);
        stubs.stub(branchInventoryModel, "lockBranchForStockRestore", async (transaction, branchId) => {
            assert.ok(transaction instanceof FakeTransaction);
            assert.equal(branchId, 12);
        });
        stubs.stub(orderAssignmentModel, "cancelActiveByOrderId", async () => ({ blocked: false }));
        stubs.stub(orderModel, "updateStatus", async () => ({ ...order, status: 4 }));
        stubs.stub(branchInventoryModel, "restoreStock", async (transaction, branchId, bookId, quantity) => {
            assert.ok(transaction instanceof FakeTransaction);
            restoreCalls.push({ branchId, bookId, quantity });
        });

        await orderService.cancelOrder(order.id, "user-1");

        assert.deepEqual(restoreCalls, [{ branchId: 12, bookId: 2, quantity: 1 }]);
        assert.equal(transactionState.committed, true);
        assert.equal(transactionState.rolledBack, false);
    });

    it("keeps cancellation restoration on aggregate stock for pre-F-01 orders", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const restoredLegacyStock = [];
        class FakeTransaction {
            async begin() { transactionState.began = true; }
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }
        const order = {
            id: "order-cancel-legacy",
            user_id: "user-1",
            branch_id: 9,
            status: 0,
            payment_method: "COD",
            items: [{ book_id: 2, quantity: 3 }],
            ghn_info: "{}",
            ghn_code: null,
            discount: null,
            shipping_discount: null
        };
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(orderModel, "findById", async () => order);
        stubs.stub(orderAssignmentModel, "cancelActiveByOrderId", async () => ({ blocked: false }));
        stubs.stub(orderModel, "updateStatus", async () => ({ ...order, status: 4 }));
        stubs.stub(bookModel, "restoreStock", async (bookId, quantity, transaction) => {
            assert.ok(transaction instanceof FakeTransaction);
            restoredLegacyStock.push({ bookId, quantity });
        });
        stubs.stub(branchInventoryModel, "restoreStock", async () => {
            assert.fail("legacy order must not restore branch inventory");
        });

        await orderService.cancelOrder(order.id, "user-1");

        assert.deepEqual(restoredLegacyStock, [{ bookId: 2, quantity: 3 }]);
        assert.equal(transactionState.committed, true);
    });

    it("rolls back cancellation if branch stock cannot be restored", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        class FakeTransaction {
            async begin() { transactionState.began = true; }
            async commit() { transactionState.committed = true; }
            async rollback() { transactionState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }
        const order = {
            id: "order-cancel-2",
            user_id: "user-1",
            branch_id: 9,
            status: 0,
            payment_method: "COD",
            items: [{ book_id: 2, quantity: 1 }],
            ghn_info: "{\"branchInventoryDeducted\":true}",
            ghn_code: null,
            discount: null,
            shipping_discount: null
        };
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(orderModel, "findById", async () => order);
        stubs.stub(branchInventoryModel, "lockBranchForStockRestore", async (transaction, branchId) => {
            assert.ok(transaction instanceof FakeTransaction);
            assert.equal(branchId, 9);
        });
        stubs.stub(orderAssignmentModel, "cancelActiveByOrderId", async () => ({ blocked: false }));
        stubs.stub(orderModel, "updateStatus", async () => ({ ...order, status: 4 }));
        stubs.stub(branchInventoryModel, "restoreStock", async () => { throw new Error("inventory restore failed"); });

        await assert.rejects(() => orderService.cancelOrder(order.id, "user-1"), /inventory restore failed/);
        assert.equal(transactionState.committed, false);
        assert.equal(transactionState.rolledBack, true);
    });
});
