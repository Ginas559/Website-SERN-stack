const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const {
    SHIPPING_RULE,
    calculateDiscountedUnitPrice,
    calculateEffectiveUnitPrice,
    getEffectiveDiscount,
    applyEffectivePricing,
    calculateShippingFee,
    calculateSelectedItemsTotals,
    isShippingPromotion
} = require("../../src/utils/pricing");
const {
    DELIVERY_ZONE,
    isHoChiMinh,
    isInternalCityHcm,
    resolveShippingZone
} = require("../../src/utils/shippingZone");

describe("Unit: pricing utils", () => {
    it("TC-UNIT-PRICE-01: tinh don gia sau giam gia hop le va ca bien 0%/100%", () => {
        assert.equal(calculateDiscountedUnitPrice(100000, 0), 100000);
        assert.equal(calculateDiscountedUnitPrice(100000, 15), 85000);
        assert.equal(calculateDiscountedUnitPrice(100000, 100), 0);
        assert.equal(calculateDiscountedUnitPrice(-5000, 20), 0);
        assert.equal(calculateDiscountedUnitPrice(100000, 150), 0);
    });

    it("TC-UNIT-PRICE-FLASH-SALE: áp dụng giá Flash Sale đúng biên thời gian và trả về giảm giá thường khi hết hạn", () => {
        const book = {
            price: 100000,
            discount: 10,
            flash_sale_discount: 50,
            flash_sale_starts_at: "2026-12-10T10:00:00.000Z",
            flash_sale_ends_at: "2026-12-10T11:00:00.000Z",
            flash_sale_is_deleted: false,
        };
        assert.equal(getEffectiveDiscount(book, new Date("2026-12-10T09:59:59.999Z")), 10);
        assert.equal(getEffectiveDiscount(book, new Date("2026-12-10T10:00:00.000Z")), 50);
        assert.equal(calculateEffectiveUnitPrice(book, new Date("2026-12-10T10:30:00.000Z")), 50000);
        assert.equal(getEffectiveDiscount(book, new Date("2026-12-10T11:00:00.000Z")), 10);
        assert.equal(getEffectiveDiscount({ ...book, flash_sale_is_deleted: true }, new Date("2026-12-10T10:30:00.000Z")), 10);
        assert.equal(applyEffectivePricing(book, new Date("2026-12-10T10:30:00.000Z")).flashSaleActive, true);
    });

    it("TC-UNIT-PRICE-02: tinh phi ship theo nguong mien phi (ca bien 0, 249999, 250000)", () => {
        assert.equal(calculateShippingFee(0), 0);
        assert.equal(calculateShippingFee(249999), SHIPPING_RULE.standardFee);
        assert.equal(calculateShippingFee(250000), 0);
        assert.equal(calculateShippingFee(500000), 0);
        assert.equal(calculateShippingFee(100000, { freeThreshold: 100000, standardFee: 30000 }), 0);
    });

    it("TC-UNIT-PRICE-03: tinh tong tien va so luong cac item duoc chon", () => {
        const result = calculateSelectedItemsTotals([
            { book_id: 1, price: 100000, discount: 10, quantity: 2 },
            { bookId: 2, price: 50000, discount: 0, quantity: 1 }
        ]);
        assert.equal(result.subtotal, 230000);
        assert.equal(result.totalQuantity, 3);
        assert.equal(result.lineItems.length, 2);
        assert.deepEqual(result.lineItems[0], {
            bookId: 1,
            quantity: 2,
            unitPrice: 90000,
            total: 180000
        });
    });

    it("TC-UNIT-PRICE-04: nhan dien ma khuyen mai FREESHIP", () => {
        assert.equal(isShippingPromotion({ code: "freeship50" }), true);
        assert.equal(isShippingPromotion({ code: "  FREESHIP_MAX " }), true);
        assert.equal(isShippingPromotion({ code: "BOOK20" }), false);
        assert.equal(isShippingPromotion(null), false);
    });

    it("TC-UNIT-PRICE-05: tach giam tien hang va ho tro ship, khong lam am phi ship", () => {
        const { calculateOrderAmounts } = require("../../src/utils/pricing");
        assert.deepEqual(calculateOrderAmounts({ subtotal: 100000, shippingFee: 20000, productDiscount: 10000, shippingDiscount: 15000 }), {
            subtotal: 100000,
            shippingFee: 20000,
            productDiscount: 10000,
            shippingDiscount: 15000,
            customerShippingFee: 5000,
            total: 95000,
            ghnCodAmount: 95000
        });
        assert.equal(calculateOrderAmounts({ subtotal: 100000, shippingFee: 5000, shippingDiscount: 15000 }).customerShippingFee, 0);
    });

    it("TC-UNIT-PRICE-06: phan loai vung giao hang theo ma tinh/quan (shippingZone)", () => {
        assert.equal(isHoChiMinh(202), true);
        assert.equal(isHoChiMinh(201), false);
        assert.equal(isInternalCityHcm(1442), true);
        assert.equal(isInternalCityHcm(9999), false);

        for (const districtId of [1451, 1464, 1465, 1466, 1467]) {
            assert.equal(resolveShippingZone({ provinceId: 202, districtId }), DELIVERY_ZONE.INTERNAL_CITY);
        }
        assert.equal(resolveShippingZone({ provinceId: 202 }), DELIVERY_ZONE.INTERNAL_CITY);
        assert.equal(resolveShippingZone({ provinceId: 201, districtId: 1451 }), DELIVERY_ZONE.OUTSIDE_HCM);
        assert.equal(resolveShippingZone(), DELIVERY_ZONE.OUTSIDE_HCM);
    });
});
