const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const cartService = require("../../src/services/cartService");
const cartModel = require("../../src/models/cartModel");
const bookModel = require("../../src/models/bookModel");
const discountService = require("../../src/services/discountService");
const storePolicyService = require("../../src/services/storePolicyService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: cartService", () => {
    it("TC-UNIT-CART-01: addItem chan bookId va quantity khong hop le (ca am va ca bien)", async () => {
        await assert.rejects(() => cartService.addItem("u-1", { bookId: 0, quantity: 1 }), /ID sách không hợp lệ/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: -3, quantity: 1 }), /ID sách không hợp lệ/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: "abc", quantity: 1 }), /ID sách không hợp lệ/);

        await assert.rejects(() => cartService.addItem("u-1", { bookId: 1, quantity: 0 }), /lớn hơn 0/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: 1, quantity: 1.5 }), /số nguyên dương/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: 1, quantity: 1001 }), /không được vượt quá 1000/);
    });

    it("TC-UNIT-CART-02: addItem chan sach khong ton tai, het hang, vuot ton kho va them thanh cong", async () => {
        stubs.stub(bookModel, "findById", async (id) => {
            if (id === 1) return { id: 1, title: "Clean Code", price: 100000, discount: 10, quantity: 5, isDelete: 0 };
            if (id === 2) return { id: 2, title: "Out of Stock", price: 50000, discount: 0, quantity: 0, isDelete: 0 };
            return null;
        });
        stubs.stub(cartModel, "getOrCreateCart", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "findDetail", async () => ({ quantity: 2 }));
        stubs.stub(cartModel, "saveItemAndSync", async () => true);
        stubs.stub(cartModel, "getCartDetails", async () => ([
            { book_id: 1, title: "Clean Code", price: 100000, discount: 10, stock_quantity: 5, book_is_deleted: 0, quantity: 3, total: 270000 }
        ]));
        stubs.stub(cartModel, "syncTotals", async () => ({ id: "cart-1", user_id: "u-1", total: 270000, total_quantity: 3 }));
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000, standardFee: 25000 }));

        await assert.rejects(() => cartService.addItem("u-1", { bookId: 99, quantity: 1 }), /không tồn tại/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: 2, quantity: 1 }), /hết hàng/);
        await assert.rejects(() => cartService.addItem("u-1", { bookId: 1, quantity: 4 }), /vượt quá tồn kho/);

        const cart = await cartService.addItem("u-1", { bookId: 1, quantity: 1 });
        assert.equal(cart.total, 270000);
        assert.equal(cart.shippingFee, 0);
    });

    it("TC-UNIT-CART-03: updateItemQuantity chan sach khong co trong gio va cap nhat thanh cong", async () => {
        stubs.stub(bookModel, "findById", async () => ({ id: 1, title: "Book", price: 80000, discount: 0, quantity: 10, isDelete: 0 }));
        stubs.stub(cartModel, "getOrCreateCart", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "findDetail", async (cartId, bookId) => (bookId === 1 ? { quantity: 1 } : null));
        stubs.stub(cartModel, "saveItemAndSync", async () => true);
        stubs.stub(cartModel, "getCartDetails", async () => ([
            { book_id: 1, title: "Book", price: 80000, discount: 0, stock_quantity: 10, book_is_deleted: 0, quantity: 3, total: 240000 }
        ]));
        stubs.stub(cartModel, "syncTotals", async () => ({ id: "cart-1", user_id: "u-1", total: 240000, total_quantity: 3 }));
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000, standardFee: 25000 }));

        await assert.rejects(() => cartService.updateItemQuantity("u-1", 5, 2), /không có trong giỏ hàng/);

        const updated = await cartService.updateItemQuantity("u-1", 1, 3);
        assert.equal(updated.total, 240000);
        assert.equal(updated.shippingFee, 25000);
    });

    it("TC-UNIT-CART-04: removeItem va clearCart xoa dung san pham va chan sach khong co trong gio", async () => {
        stubs.stub(cartModel, "getOrCreateCart", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "findDetail", async (cartId, bookId) => (bookId === 1 ? { quantity: 1 } : null));
        stubs.stub(cartModel, "removeItemAndSync", async () => true);
        stubs.stub(cartModel, "clearCartAndSync", async () => true);
        stubs.stub(cartModel, "getCartDetails", async () => []);
        stubs.stub(cartModel, "syncTotals", async () => ({ id: "cart-1", user_id: "u-1", total: 0, total_quantity: 0 }));
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000, standardFee: 25000 }));

        await assert.rejects(() => cartService.removeItem("u-1", 99), /không có trong giỏ hàng/);

        const afterRemove = await cartService.removeItem("u-1", 1);
        assert.equal(afterRemove.items.length, 0);

        const afterClear = await cartService.clearCart("u-1");
        assert.equal(afterClear.total, 0);
    });

    it("TC-UNIT-CART-05: calculateCartSummary tinh tong goc, tien giam va phi ship", async () => {
        stubs.stub(cartModel, "getOrCreateCart", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Book A", price: 100000, discount: 20, quantity: 2, book_is_deleted: 0 }
        ]);
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000, standardFee: 25000 }));

        const summary = await cartService.calculateCartSummary("u-1");
        assert.equal(summary.subtotal, 200000);
        assert.equal(summary.discountTotal, 40000);
        assert.equal(summary.finalTotal, 160000);
        assert.equal(summary.shippingFee, 25000);
    });

    it("TC-UNIT-CART-06: validateCart phat hien gio trong, sach het hang, ngung kinh doanh va doi gia", async () => {
        stubs.stub(cartModel, "getOrCreateCart", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => []);

        const emptyRes = await cartService.validateCart("u-1");
        assert.equal(emptyRes.isValid, false);
        assert.match(emptyRes.message, /đang trống/);

        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Out Stock", price: 50000, discount: 0, stock_quantity: 0, quantity: 1, total: 50000, book_is_deleted: 0 },
            { book_id: 2, title: "Old Book", price: 50000, discount: 0, stock_quantity: 5, quantity: 1, total: 50000, book_is_deleted: 1 },
            { book_id: 3, title: "Price Changed", price: 100000, discount: 0, stock_quantity: 5, quantity: 1, total: 80000, book_is_deleted: 0 }
        ]);

        const invalidRes = await cartService.validateCart("u-1");
        assert.equal(invalidRes.isValid, false);
        assert.equal(invalidRes.items[0].status, "OUT_OF_STOCK");
        assert.equal(invalidRes.items[1].status, "DISCONTINUED");
        assert.equal(invalidRes.items[2].status, "PRICE_CHANGED");
    });

    it("TC-UNIT-CART-07: applyCoupon chan ma rong/gio trong va ap ma thanh cong cho item duoc chon", async () => {
        await assert.rejects(() => cartService.applyCoupon("u-1", { code: "" }), /cung cấp mã khuyến mãi/);

        stubs.stub(cartModel, "findByUserId", async () => ({ id: "cart-1", user_id: "u-1" }));
        stubs.stub(cartModel, "getCartDetails", async () => [
            { book_id: 1, title: "Book A", price: 200000, discount: 0, stock_quantity: 5, quantity: 1, book_is_deleted: 0 }
        ]);
        stubs.stub(discountService, "validateAndCalculatePromotion", async ({ code, subtotal }) => ({
            discount: { code: code.trim().toUpperCase(), discount_type: "FIXED", value: 20000 },
            subtotal,
            shippingFee: 25000,
            shippingRule: { freeThreshold: 250000, standardFee: 25000 },
            discountAmount: 20000,
            finalTotal: subtotal + 25000 - 20000,
            message: "Áp dụng mã khuyến mãi thành công."
        }));

        const res = await cartService.applyCoupon("u-1", { code: "sale20", selectedBookIds: [1] });
        assert.equal(res.isValid, true);
        assert.equal(res.couponCode, "SALE20");
        assert.equal(res.discountAmount, 20000);
    });
});
