const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderService = require("../../src/services/orderService");
const branchModel = require("../../src/models/branchModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const cartModel = require("../../src/models/cartModel");
const orderItemModel = require("../../src/models/orderItemModel");
const orderModel = require("../../src/models/orderModel");
const paymentService = require("../../src/services/paymentService");
const bookModel = require("../../src/models/bookModel");
const ghnService = require("../../src/services/ghnService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Integration: orderService.createOrderFromCart", () => {
    const validBasePayload = {
        branchId: 1,
        receiverName: "Nguyen Van A",
        phone: "0901234567",
        address: "1 Vo Van Ngan, Thu Duc",
        paymentMethod: "COD",
        toDistrictId: 1451,
        toWardCode: "20901",
        provinceId: 202
    };

    it("TC-INT-ORD-01: chan thong tin nguoi nhan va phuong thuc thanh toan khong hop le", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        await assert.rejects(() => orderService.createOrderFromCart(null, validBasePayload), /không hợp lệ/);
        const pricedPayload = { ...validBasePayload, items: [{ bookId: 1, quantity: 1, expectedUnitPrice: 100000 }] };
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...pricedPayload, receiverName: "" }), /Họ tên người nhận/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", {
            ...pricedPayload,
            receiverName: "",
            fullName: "Test Shipper",
        }), /Họ tên người nhận/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...pricedPayload, phone: "123" }), /Số điện thoại/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...pricedPayload, address: "" }), /Địa chỉ nhận hàng/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...pricedPayload, paymentMethod: "BITCOIN" }), /Phương thức thanh toán/);
    });

    it("TC-INT-ORD-02: chan gio hang khong ton tai, gio rong hoac sach vuot ton kho", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[1, 1]]));
        stubs.stub(cartModel, "findByUserId", async (uid) => (uid === "no-cart" ? null : { id: "c-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => []);

        await assert.rejects(() => orderService.createOrderFromCart("no-cart", validBasePayload), /Giỏ hàng không tồn tại/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", validBasePayload), /Giỏ hàng của bạn đang trống/);

        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Book A", price: 100000, discount: 0, stock_quantity: 100, quantity: 3, book_is_deleted: 0 }
        ]);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", validBasePayload), /chỉ còn 1 cuốn/);
    });

    it("stores the original price and Flash Sale discount on order line snapshots", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchModel, "findByIdForUpdate", async () => ({
            id: 1,
            code: "CN01",
            name: "Test branch",
            address: "Test address",
            phone: null,
            district_name: "Test district",
            province_name: "Test province",
            is_active: true,
            isDelete: false,
        }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[41, 10]]));
        stubs.stub(branchInventoryModel, "deductStock", async () => 9);
        const saleNow = Date.now();
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "c-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [{
            book_id: 41, title: "Đắc Nhân Tâm", price: 86000, discount: 0,
            flash_sale_discount: 22, flash_sale_starts_at: new Date(saleNow - 60000),
            flash_sale_ends_at: new Date(saleNow + 3600000), flash_sale_is_deleted: false,
            stock_quantity: 10, quantity: 1, book_is_deleted: 0,
        }]);
        let capturedItems;
        stubs.stub(orderItemModel, "createMany", async (_orderId, items) => {
            capturedItems = items;
            return [];
        });
        stubs.stub(bookModel, "deductStock", async () => true);
        stubs.stub(orderModel, "create", async () => ({ id: "order-test" }));
        stubs.stub(orderModel, "findById", async () => ({ id: "order-test", total: 99080, status: 0 }));
        stubs.stub(orderModel, "updateGhnInfo", async () => ({}));
        stubs.stub(orderModel, "updateStatus", async () => ({}));
        stubs.stub(paymentService, "generatePaymentUrl", () => "https://payment.test");
        stubs.stub(ghnService, "calculateShippingFee", async () => ({ shippingFee: 32000, deliveryType: "GHN" }));
        stubs.stub(ghnService, "createShippingOrder", async (payload) => {
            assert.equal(payload.items[0].price, 67080);
            return { order_code: "GHN-FLASH-SALE-001" };
        });
        stubs.stub(require("../../src/config/connectDB"), "connectDB", async () => ({
            close: async () => {},
        }));
        const transactionStub = {
            begin: async () => {}, commit: async () => {}, rollback: async () => {},
        };
        const sql = require("../../src/config/connectDB").sql;
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", function Transaction() { return transactionStub; });
        stubs.stub(sql.Request.prototype, "query", async function query() { return { recordset: [], rowsAffected: [1] }; });
        const service = require("../../src/services/orderService");
        await service.createOrderFromCart("u-1", {
            ...validBasePayload,
            paymentMethod: "COD",
            expectedShippingFee: 32000,
            items: [{ bookId: 41, quantity: 1, expectedUnitPrice: 67080 }],
        });
        assert.equal(capturedItems[0].unitPrice, 67080);
        assert.equal(capturedItems[0].originalUnitPrice, 86000);
        assert.equal(capturedItems[0].appliedDiscount, 22);
        assert.equal(capturedItems[0].appliedPromotionType, "FLASH_SALE");
    });

    it("blocks order creation when a Flash Sale expires after checkout began", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[41, 10]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "c-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 41, title: "Đắc Nhân Tâm", price: 86000, discount: 0, stock_quantity: 10, quantity: 1, book_is_deleted: 0,
                flash_sale_discount: null, flash_sale_starts_at: null, flash_sale_ends_at: null, flash_sale_is_deleted: null }
        ]);

        await assert.rejects(
            () => orderService.createOrderFromCart("u-1", {
                ...validBasePayload,
                items: [{ bookId: 41, quantity: 1, expectedUnitPrice: 51600 }],
            }),
            (error) => error.statusCode === 409
                && error.code === "CART_PRICE_CHANGED"
                && /Đắc Nhân Tâm/.test(error.message)
                && /86\.000đ/.test(error.message)
        );
    });

    it("TC-INT-ORD-03: phat hien sai lech phi van chuyen GHN (expectedShippingFee mismatch -> 409)", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[1, 10]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "c-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Book A", price: 100000, discount: 0, stock_quantity: 10, quantity: 1, book_is_deleted: 0,
                flash_sale_discount: null, flash_sale_starts_at: null, flash_sale_ends_at: null, flash_sale_is_deleted: null }
        ]);
        stubs.stub(ghnService, "calculateShippingFee", async () => ({ shippingFee: 32000, deliveryType: "GHN" }));

        await assert.rejects(
            () => orderService.createOrderFromCart("u-1", {
                ...validBasePayload,
                expectedShippingFee: 25000,
                items: [{ bookId: 1, quantity: 1, expectedUnitPrice: 100000 }],
            }),
            (err) => err.statusCode === 409 && /Phí vận chuyển/.test(err.message)
        );
    });
});
