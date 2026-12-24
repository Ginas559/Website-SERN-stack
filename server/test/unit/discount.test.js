const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const discountService = require("../../src/services/discountService");
const discountModel = require("../../src/models/discountModel");
const storePolicyService = require("../../src/services/storePolicyService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: discountService", () => {
    it("TC-UNIT-DISC-01: createDiscount chan du lieu am, % > 100, ngay ket thuc < ngay bat dau", async () => {
        await assert.rejects(() => discountService.createDiscount({ code: "" }), /không được để trống/);
        await assert.rejects(() => discountService.createDiscount({ code: "SALE", discount_type: "BAD", value: 10 }), /PERCENT hoặc FIXED/);
        await assert.rejects(() => discountService.createDiscount({ code: "SALE", discount_type: "PERCENT", value: 105 }), /không được vượt quá 100%/);
        await assert.rejects(() => discountService.createDiscount({ code: "SALE", discount_type: "FIXED", value: 0 }), /lớn hơn 0/);
        await assert.rejects(() => discountService.createDiscount({
            code: "SALE",
            discount_type: "FIXED",
            value: 10000,
            startDate: "2026-12-10",
            expiredAt: "2026-12-01"
        }), /Ngày bắt đầu không được lớn hơn/);
    });

    it("TC-UNIT-DISC-02: calculateDiscountValue tinh giam gia PERCENT co tran maxDiscountValue va FIXED", () => {
        const percentRule = { discount_type: "PERCENT", value: 20, maxDiscountValue: 30000 };
        assert.equal(discountService.calculateDiscountValue(percentRule, 100000), 20000);
        assert.equal(discountService.calculateDiscountValue(percentRule, 500000), 30000);

        const fixedRule = { discount_type: "FIXED", value: 50000 };
        assert.equal(discountService.calculateDiscountValue(fixedRule, 40000), 40000);
        assert.equal(discountService.calculateDiscountValue(fixedRule, 0), 0);
    });

    it("TC-UNIT-DISC-03: getDiscountByCode chan ma het han, chua den ngay ap dung, het luot", async () => {
        const past = new Date(Date.now() - 86400000).toISOString();
        const future = new Date(Date.now() + 86400000).toISOString();

        stubs.stub(discountModel, "findByCode", async (code) => {
            if (code === "NOTFOUND") return null;
            if (code === "FUTURE") return { id: 1, code, startDate: future, usedCount: 0, quantity: 10 };
            if (code === "EXPIRED") return { id: 2, code, expiredAt: past, usedCount: 0, quantity: 10 };
            if (code === "SOLDOUT") return { id: 3, code, usedCount: 10, quantity: 10 };
            return { id: 4, code, discount_type: "FIXED", value: 20000, usedCount: 1, quantity: 10 };
        });

        await assert.rejects(() => discountService.getDiscountByCode("NOTFOUND"), /không tồn tại/);
        await assert.rejects(() => discountService.getDiscountByCode("FUTURE"), /chưa đến thời gian/);
        await assert.rejects(() => discountService.getDiscountByCode("EXPIRED"), /đã hết hạn/);
        await assert.rejects(() => discountService.getDiscountByCode("SOLDOUT"), /hết lượt/);

        const valid = await discountService.getDiscountByCode("  save20 ");
        assert.equal(valid.code, "SAVE20");
    });

    it("TC-UNIT-DISC-04: validateAndCalculatePromotion tinh giam gia don hang va FREESHIP", async () => {
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000 }));
        stubs.stub(discountModel, "findByCode", async (code) => {
            if (code === "FREESHIP25") {
                return { id: 10, code: "FREESHIP25", discount_type: "FIXED", value: 25000, minimumOrderValue: 100000, usedCount: 0, quantity: 50 };
            }
            return { id: 11, code: "BOOK10", discount_type: "PERCENT", value: 10, maxDiscountValue: 50000, minimumOrderValue: 100000, usedCount: 0, quantity: 50 };
        });

        await assert.rejects(
            () => discountService.validateAndCalculatePromotion({ code: "BOOK10", subtotal: 50000 }),
            /Đơn hàng phải từ/
        );

        const promoRes = await discountService.validateAndCalculatePromotion({ code: "BOOK10", subtotal: 200000 });
        assert.equal(promoRes.isValid, true);
        assert.equal(promoRes.discountAmount, 20000);
        assert.equal(promoRes.shippingFee, null);
        assert.equal(promoRes.finalTotal, 200000 - 20000);

        const freeshipRes = await discountService.validateAndCalculatePromotion({ code: "FREESHIP25", subtotal: 200000, shippingFee: 25000 });
        assert.equal(freeshipRes.isValid, true);
        assert.equal(freeshipRes.promotion_scope, "SHIPPING");
        assert.equal(freeshipRes.discountAmount, 25000);
        assert.equal(freeshipRes.finalTotal, 200000);
    });

    it("TC-UNIT-DISC-05: voucher ship tinh theo phi quote, tran o phi thuc te va can dia chi", async () => {
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({
            freeThreshold: 250000,
            perKmFee: 5000,
            minFee: 15000
        }));
        stubs.stub(discountModel, "findByCode", async (code) => {
            if (code === "SHIP15") return {
                id: 20, code, promotion_scope: "SHIPPING", discount_type: "FIXED", value: 15000,
                minimumOrderValue: 50000, usedCount: 0, quantity: 10
            };
            if (code === "BOOK10") return {
                id: 21, code, promotion_scope: "ORDER", discount_type: "FIXED", value: 10000,
                minimumOrderValue: 50000, usedCount: 0, quantity: 10
            };
            return null;
        });

        await assert.rejects(
            () => discountService.validateAndCalculatePromotion({ code: "SHIP15", subtotal: 100000 }),
            /chọn địa chỉ.*phí vận chuyển/i
        );

        const ghnPromo = await discountService.validateAndCalculatePromotion({
            code: "SHIP15", subtotal: 100000, shippingFee: 20000
        });
        assert.equal(ghnPromo.discountAmount, 15000);
        assert.equal(ghnPromo.finalTotal, 105000);

        const lowFeePromo = await discountService.validateAndCalculatePromotion({
            code: "SHIP15", subtotal: 100000, shippingFee: 5000
        });
        assert.equal(lowFeePromo.discountAmount, 5000);
        assert.equal(lowFeePromo.finalTotal, 100000);

        const orderPromo = await discountService.validateAndCalculatePromotion({
            code: "BOOK10", subtotal: 100000, shippingFee: 20000
        });
        assert.equal(orderPromo.promotion_scope, "ORDER");
        assert.equal(orderPromo.discountAmount, 10000);
        assert.equal(orderPromo.finalTotal, 110000);
    });

    it("TC-UNIT-DISC-06: voucher ship chi nhan fixed discount", async () => {
        await assert.rejects(() => discountService.createDiscount({
            code: "SHIP_PERCENT",
            promotion_scope: "SHIPPING",
            discount_type: "PERCENT",
            value: 10
        }), /chỉ hỗ trợ giảm số tiền cố định/);
    });
});
