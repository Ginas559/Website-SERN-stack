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

describe("Integration: cross-feature checkout (Multi-branch + Flash Sale + Vouchers + HCM Internal Shipping)", () => {
    it("TC-INT-XFEAT-01: kết hợp chi nhánh HCM + Flash Sale + mã giảm hàng + mã ship + giao nội thành không âm phí ship", async () => {
        const now = Date.now();
        const capturedOrder = {};
        let capturedItems = [];
        let deductedCall = null;
        let ghnOrderCreated = false;
        const txState = { committed: false, rolledBack: false };

        class FakeTransaction {
            async begin() {}
            async commit() { txState.committed = true; }
            async rollback() { txState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }

        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(branchModel, "findById", async () => ({ id: 9, name: "CN Thủ Đức", is_active: true, isDelete: false }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 9, name: "CN Thủ Đức", is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[10, 8]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-xfeat" }));
        stubs.stub(cartModel, "getCartDetails", async () => [{
            book_id: 10,
            title: "Design Patterns",
            price: 200000,
            discount: 10,
            stock_quantity: 8,
            quantity: 2,
            book_is_deleted: 0,
            flash_sale_discount: 50,
            flash_sale_starts_at: new Date(now - 60000).toISOString(),
            flash_sale_ends_at: new Date(now + 600000).toISOString(),
            flash_sale_is_deleted: 0,
        }]);
        stubs.stub(ghnService, "calculateShippingFee", async () => ({
            shippingFee: 25000,
            deliveryType: "INTERNAL",
            deliveryProvider: "Nội thành TP.HCM",
            estimatedDelivery: "Trong ngày",
            distanceKm: 5.0,
        }));
        stubs.stub(discountService, "validateAndCalculatePromotion", async ({ code, subtotal, shippingFee }) => {
            if (code === "BOOK15") {
                return {
                    isValid: true,
                    promotion_scope: "ORDER",
                    discount: { id: 21, code, promotion_scope: "ORDER" },
                    discountAmount: 15000,
                    finalTotal: subtotal + shippingFee - 15000,
                };
            }
            if (code === "SHIP30") {
                // Voucher ship 30k lớn hơn phí ship 25k -> chỉ giảm tối đa 25k, không âm phí ship
                const capped = Math.min(30000, shippingFee);
                return {
                    isValid: true,
                    promotion_scope: "SHIPPING",
                    discount: { id: 22, code, promotion_scope: "SHIPPING" },
                    discountAmount: capped,
                    finalTotal: subtotal + shippingFee - capped,
                };
            }
            throw new Error(`Unexpected coupon ${code}`);
        });
        stubs.stub(discountModel, "incrementUsedCount", async (id) => ({ id }));
        stubs.stub(orderModel, "create", async (data) => {
            Object.assign(capturedOrder, data);
            return { id: data.id, total: data.total };
        });
        stubs.stub(orderItemModel, "createMany", async (_orderId, items) => {
            capturedItems = items;
            return items;
        });
        stubs.stub(branchInventoryModel, "deductStock", async (_tx, branchId, bookId, qty) => {
            deductedCall = { branchId, bookId, qty };
            return true;
        });
        stubs.stub(ghnService, "createShippingOrder", async () => {
            ghnOrderCreated = true;
            return { order_code: "SHOULD-NOT-CALL" };
        });

        const result = await orderService.createOrderFromCart("user-xfeat", {
            branchId: 9,
            receiverName: "Trần Thị B",
            phone: "0912345678",
            address: "1 Võ Văn Ngân, Linh Chiểu, Thủ Đức",
            paymentMethod: "COD",
            provinceId: 202,
            toDistrictId: 1451,
            toWardCode: "20901",
            items: [{ bookId: 10, quantity: 2, expectedUnitPrice: 100000 }],
            productCouponCode: "BOOK15",
            shippingCouponCode: "SHIP30",
        });

        // 2 cuốn x 100,000đ (Flash Sale 50% từ 200,000đ) = 200,000đ; giảm hàng 15,000đ; ship 25,000đ - 25,000đ = 0đ => 185,000đ
        assert.equal(txState.committed, true);
        assert.equal(txState.rolledBack, false);
        assert.equal(ghnOrderCreated, false);
        assert.equal(capturedOrder.branchId, 9);
        assert.equal(capturedOrder.total, 185000);
        assert.equal(capturedOrder.ghnInfo.productDiscountAmount, 15000);
        assert.equal(capturedOrder.ghnInfo.shippingDiscountAmount, 25000);
        assert.equal(capturedOrder.ghnInfo.customerShippingFee, 0);
        assert.equal(capturedItems.length, 1);
        assert.equal(capturedItems[0].originalUnitPrice, 200000);
        assert.equal(capturedItems[0].unitPrice, 100000);
        assert.equal(capturedItems[0].appliedDiscount, 50);
        assert.equal(capturedItems[0].appliedPromotionType, "FLASH_SALE");
        assert.deepEqual(deductedCall, { branchId: 9, bookId: 10, qty: 2 });
        assert.equal(result.total, 185000);
    });

    it("TC-INT-XFEAT-02: chặn checkout với mã 409 khi Flash Sale hết hạn trước khi tạo đơn dù có voucher", async () => {
        const now = Date.now();
        let orderCreated = false;

        stubs.stub(branchModel, "findById", async () => ({ id: 9, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[10, 5]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-expired" }));
        stubs.stub(cartModel, "getCartDetails", async () => [{
            book_id: 10,
            title: "Design Patterns",
            price: 200000,
            discount: 10, // giá thường 180,000đ
            stock_quantity: 5,
            quantity: 1,
            book_is_deleted: 0,
            flash_sale_discount: 50,
            flash_sale_starts_at: new Date(now - 3600000).toISOString(),
            flash_sale_ends_at: new Date(now - 1000).toISOString(), // đã hết hạn
            flash_sale_is_deleted: 0,
        }]);
        stubs.stub(orderModel, "create", async () => {
            orderCreated = true;
            return { id: "should-not-create" };
        });

        await assert.rejects(
            () => orderService.createOrderFromCart("user-xfeat", {
                branchId: 9,
                receiverName: "Trần Thị B",
                phone: "0912345678",
                address: "1 Võ Văn Ngân, Thủ Đức",
                paymentMethod: "COD",
                provinceId: 202,
                toDistrictId: 1451,
                toWardCode: "20901",
                items: [{ bookId: 10, quantity: 1, expectedUnitPrice: 100000 }],
                productCouponCode: "BOOK15",
            }),
            (err) => err.statusCode === 409
        );
        assert.equal(orderCreated, false);
    });

    it("TC-INT-XFEAT-03: rollback transaction sạch khi chi nhánh HCM bị tắt hoạt động giữa chừng", async () => {
        const txState = { committed: false, rolledBack: false };
        class FakeTransaction {
            async begin() {}
            async commit() { txState.committed = true; }
            async rollback() { txState.rolledBack = true; }
        }
        class FakeRequest {
            input() { return this; }
            async query() { return { recordset: [] }; }
        }

        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(branchModel, "findById", async () => ({ id: 9, is_active: true, isDelete: false }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({ id: 9, is_active: false, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[10, 5]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-branch-off" }));
        stubs.stub(cartModel, "getCartDetails", async () => [{
            book_id: 10,
            title: "Clean Architecture",
            price: 150000,
            discount: 0,
            stock_quantity: 5,
            quantity: 1,
            book_is_deleted: 0,
            flash_sale_discount: null,
            flash_sale_starts_at: null,
            flash_sale_ends_at: null,
            flash_sale_is_deleted: null,
        }]);
        stubs.stub(ghnService, "calculateShippingFee", async () => ({
            shippingFee: 15000,
            deliveryType: "INTERNAL",
            deliveryProvider: "Nội thành TP.HCM",
            estimatedDelivery: "Trong ngày",
        }));

        await assert.rejects(
            () => orderService.createOrderFromCart("user-xfeat", {
                branchId: 9,
                receiverName: "Trần Thị B",
                phone: "0912345678",
                address: "1 Võ Văn Ngân, Thủ Đức",
                paymentMethod: "COD",
                provinceId: 202,
                toDistrictId: 1451,
                toWardCode: "20901",
                items: [{ bookId: 10, quantity: 1, expectedUnitPrice: 150000 }],
            }),
            (err) => err.statusCode === 400 || err.statusCode === 409
        );
        assert.equal(txState.committed, false);
        assert.equal(txState.rolledBack, true);
    });
});
