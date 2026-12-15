const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderService = require("../../src/services/orderService");
const branchModel = require("../../src/models/branchModel");
const cartModel = require("../../src/models/cartModel");
const orderModel = require("../../src/models/orderModel");
const orderItemModel = require("../../src/models/orderItemModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const discountModel = require("../../src/models/discountModel");
const discountService = require("../../src/services/discountService");
const ghnService = require("../../src/services/ghnService");

const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Integration: order with product and shipping vouchers", () => {
    it("TC-INT-ORD-PROMO-01: tinh tong, COD, phi GHN va ghi hai voucher tach biet", async () => {
        const capturedOrder = {};
        const capturedGhn = {};
        const incrementedDiscounts = [];

        class FakeTransaction {
            async begin() {}
            async commit() {}
            async rollback() {}
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }

        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(branchModel, "findById", async () => ({ id: 7, is_active: true, isDelete: false }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 7, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[1, 5]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-1" }));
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
            deliveryProvider: "GHN Express",
            estimatedDelivery: "2-4 days"
        }));
        stubs.stub(discountService, "validateAndCalculatePromotion", async ({ code, subtotal, shippingFee }) => {
            if (code === "BOOK10") return {
                isValid: true,
                promotion_scope: "ORDER",
                discount: { id: 11, code, promotion_scope: "ORDER" },
                discountAmount: 10000,
                finalTotal: subtotal + shippingFee - 10000
            };
            if (code === "SHIP15") return {
                isValid: true,
                promotion_scope: "SHIPPING",
                discount: { id: 12, code, promotion_scope: "SHIPPING" },
                discountAmount: Math.min(15000, shippingFee),
                finalTotal: subtotal + shippingFee - Math.min(15000, shippingFee)
            };
            throw new Error(`Unexpected coupon ${code}`);
        });
        stubs.stub(discountModel, "incrementUsedCount", async (id) => {
            incrementedDiscounts.push(id);
            return { id };
        });
        stubs.stub(orderModel, "create", async (data) => {
            Object.assign(capturedOrder, data);
            return { id: data.id, total: data.total, discount: data.discount, shipping_discount: data.shippingDiscount };
        });
        stubs.stub(orderItemModel, "createMany", async (_orderId, items) => items);
        stubs.stub(branchInventoryModel, "deductStock", async () => true);
        stubs.stub(ghnService, "createShippingOrder", async (payload) => {
            Object.assign(capturedGhn, payload);
            return { order_code: "GHN-TEST-001" };
        });

        const result = await orderService.createOrderFromCart("user-1", {
            branchId: 7,
            receiverName: "Nguyen Van A",
            phone: "0901234567",
            address: "1 Vo Van Ngan, Thu Duc",
            paymentMethod: "COD",
            toDistrictId: 1451,
            toWardCode: "20901",
            provinceId: 201,
            items: [{ bookId: 1, quantity: 1, expectedUnitPrice: 100000 }],
            productCouponCode: "BOOK10",
            shippingCouponCode: "SHIP15"
        });

        assert.equal(capturedOrder.total, 95000);
        assert.equal(capturedOrder.branchId, 7);
        assert.equal(capturedOrder.discount, 11);
        assert.equal(capturedOrder.shippingDiscount, 12);
        assert.equal(capturedOrder.ghnFee, 20000);
        assert.equal(capturedOrder.ghnInfo.productDiscountAmount, 10000);
        assert.equal(capturedOrder.ghnInfo.shippingDiscountAmount, 15000);
        assert.equal(capturedOrder.ghnInfo.customerShippingFee, 5000);
        assert.equal(capturedOrder.ghnInfo.productCouponCode, "BOOK10");
        assert.equal(capturedOrder.ghnInfo.shippingCouponCode, "SHIP15");
        assert.equal(capturedGhn.codAmount, 95000);
        assert.equal(capturedGhn.insuranceValue, 90000);
        assert.deepEqual(incrementedDiscounts, [11, 12]);
        assert.equal(result.total, 95000);
    });
});
