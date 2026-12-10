const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderService = require("../../src/services/orderService");
const cartModel = require("../../src/models/cartModel");
const orderModel = require("../../src/models/orderModel");
const orderItemModel = require("../../src/models/orderItemModel");
const bookModel = require("../../src/models/bookModel");
const ghnService = require("../../src/services/ghnService");

const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function stubValidGhnOrderFlow({ transactionState, failOnStockDeduction = false, failDatabaseConnect = false, failOnCommit = false }) {
    const cancelledGhnCodes = [];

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
    stubs.stub(orderModel, "create", async (data) => ({ id: data.id, total: data.total }));
    stubs.stub(orderItemModel, "createMany", async (_orderId, items) => items);
    stubs.stub(bookModel, "deductStock", async () => {
        if (failOnStockDeduction) throw new Error("simulated concurrent stock depletion");
        return true;
    });

    return { cancelledGhnCodes };
}

const orderPayload = {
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
    it("cancels the shipment when the SQL connection fails before transaction creation", async () => {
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
        assert.deepEqual(cancelledGhnCodes, ["GHN-ROLLBACK-001"]);
    });

    it("cancels an already-created shipment when SQL order writes roll back", async () => {
        const transactionState = { began: false, committed: false, rolledBack: false };
        const { cancelledGhnCodes } = stubValidGhnOrderFlow({
            transactionState,
            failOnStockDeduction: true
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-1", orderPayload),
            /simulated concurrent stock depletion/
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
});
