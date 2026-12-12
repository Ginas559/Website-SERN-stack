const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderModel = require("../../src/models/orderModel");
const ghnService = require("../../src/services/ghnService");
const orderService = require("../../src/services/orderService");
const { normalizeGhnTracking } = require("../../src/utils/ghnTracking");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("GHN tracking details", () => {
    it("normalizes ETA, parcel measurements, COD and item names without exposing raw contacts", () => {
        const normalized = normalizeGhnTracking({
            order_code: "LYC67C",
            status: "ready_to_pick",
            leadtime: "2026-11-23T16:59:59Z",
            weight: 600,
            length: 20,
            width: 15,
            height: 10,
            cod_amount: 171000,
            total_fee: 49500,
            to_phone: "0900000000",
            from_address: "Private warehouse address",
            items: [{ name: "Chủ Nghĩa Khắc Kỷ", quantity: 1 }]
        }, {}, "LYC67C");

        assert.equal(normalized.statusLabel, "Chờ lấy hàng");
        assert.equal(normalized.expectedDeliveryTime, "2026-11-23T16:59:59Z");
        assert.equal(normalized.weightGrams, 600);
        assert.equal(normalized.lengthCm, 20);
        assert.equal(normalized.codAmount, 171000);
        assert.deepEqual(normalized.items, [{ name: "Chủ Nghĩa Khắc Kỷ", quantity: 1 }]);
        assert.equal(Object.hasOwn(normalized, "to_phone"), false);
        assert.equal(Object.hasOwn(normalized, "from_address"), false);
    });

    it("allows the owner to read tracking and returns only normalized shipment fields", async () => {
        stubs.stub(orderModel, "findById", async () => ({
            id: "order-1",
            user_id: "user-1",
            ghn_code: "LYC67C",
            ghn_response: { expected_delivery_time: "2026-11-23T16:59:59Z" }
        }));
        stubs.stub(ghnService, "getShippingOrderDetail", async () => ({
            order_code: "LYC67C",
            status: "delivering",
            weight: 600,
            to_phone: "0900000000"
        }));

        const tracking = await orderService.getGhnTrackingDetails("order-1", "user-1");

        assert.equal(tracking.orderCode, "LYC67C");
        assert.equal(tracking.statusLabel, "Đang giao hàng");
        assert.equal(tracking.expectedDeliveryTime, "2026-11-23T16:59:59Z");
        assert.equal(Object.hasOwn(tracking, "to_phone"), false);
        assert.equal(tracking.codAmount, undefined);
        assert.equal(tracking.shippingFee, undefined);
    });

    it("does not fetch GHN details for a different customer's order", async () => {
        let ghnFetchCalled = false;
        stubs.stub(orderModel, "findById", async () => ({
            id: "order-2",
            user_id: "another-user",
            ghn_code: "LYC67C"
        }));
        stubs.stub(ghnService, "getShippingOrderDetail", async () => {
            ghnFetchCalled = true;
            return {};
        });

        await assert.rejects(
            () => orderService.getGhnTrackingDetails("order-2", "user-1"),
            (error) => error.statusCode === 403
        );
        assert.equal(ghnFetchCalled, false);
    });

    it("allows Admin to view a shipment without changing the owning user's scope", async () => {
        stubs.stub(orderModel, "findById", async () => ({
            id: "order-3",
            user_id: "user-3",
            ghn_code: "LYC67C"
        }));
        stubs.stub(ghnService, "getShippingOrderDetail", async () => ({
            order_code: "LYC67C",
            status: "picked"
        }));

        const tracking = await orderService.getGhnTrackingDetails("order-3", null, { actorRole: "Admin" });
        assert.equal(tracking.statusLabel, "Đã lấy hàng");
        assert.equal(tracking.codAmount, null);
    });
});
