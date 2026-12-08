const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderService = require("../../src/services/orderService");
const branchModel = require("../../src/models/branchModel");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const cartModel = require("../../src/models/cartModel");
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
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...validBasePayload, receiverName: "" }), /Họ tên người nhận/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...validBasePayload, phone: "123" }), /Số điện thoại/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...validBasePayload, address: "" }), /Địa chỉ nhận hàng/);
        await assert.rejects(() => orderService.createOrderFromCart("u-1", { ...validBasePayload, paymentMethod: "BITCOIN" }), /Phương thức thanh toán/);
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

    it("TC-INT-ORD-03: phat hien sai lech phi van chuyen GHN (expectedShippingFee mismatch -> 409)", async () => {
        stubs.stub(branchModel, "findById", async () => ({ id: 1, is_active: true, isDelete: false }));
        stubs.stub(branchInventoryModel, "getStockByBranchMap", async () => new Map([[1, 10]]));
        stubs.stub(cartModel, "findByUserId", async () => ({ id: "c-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Book A", price: 100000, discount: 0, stock_quantity: 10, quantity: 1, book_is_deleted: 0 }
        ]);
        stubs.stub(ghnService, "calculateShippingFee", async () => ({ shippingFee: 32000, deliveryType: "GHN" }));

        await assert.rejects(
            () => orderService.createOrderFromCart("u-1", { ...validBasePayload, expectedShippingFee: 25000 }),
            (err) => err.statusCode === 409 && /Phí vận chuyển/.test(err.message)
        );
    });
});
