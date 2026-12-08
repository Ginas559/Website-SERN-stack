const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const {
    SHIPPING_RULE,
    calculateDistanceShippingFee,
    calculateShippingFee
} = require("../../src/utils/pricing");
const {
    ROAD_DISTANCE_FACTOR,
    haversineKm,
    estimateRoadKm,
    isValidCoordinate,
    roundKm
} = require("../../src/utils/geoDistance");
const { SHOP_ORIGIN, findAreaPoint } = require("../../src/services/shippingDistanceService");

describe("Unit: phi ship noi thanh theo km", () => {
    it("TC-UNIT-SHIPKM-01: cong thuc 5000d/km, lam tron 1000d, san 15000d va tran 40000d", () => {
        assert.equal(calculateDistanceShippingFee(0).fee, SHIPPING_RULE.minFee);
        assert.equal(calculateDistanceShippingFee(1.7).fee, 15000);
        assert.equal(calculateDistanceShippingFee(1.7).appliedMinFee, true);
        assert.equal(calculateDistanceShippingFee(3).fee, 15000);
        assert.equal(calculateDistanceShippingFee(3).appliedMinFee, false);
        assert.equal(calculateDistanceShippingFee(5).fee, 25000);
        assert.equal(calculateDistanceShippingFee(7.2).fee, 36000);
        assert.equal(calculateDistanceShippingFee(8).fee, 40000);
        assert.equal(calculateDistanceShippingFee(8).appliedMaxFee, false);
        assert.equal(calculateDistanceShippingFee(14.2).fee, 40000);
        assert.equal(calculateDistanceShippingFee(14.2).appliedMaxFee, true);
        assert.equal(calculateDistanceShippingFee(25.4).fee, 40000);
    });

    it("TC-UNIT-SHIPKM-02: km am/NaN/rac thi ve 0 va van thu muc toi thieu, khong ra phi am", () => {
        for (const bad of [-5, NaN, "abc", null, undefined]) {
            const result = calculateDistanceShippingFee(bad);
            assert.equal(result.distanceKm, 0);
            assert.equal(result.fee, SHIPPING_RULE.minFee);
        }
    });

    it("TC-UNIT-SHIPKM-03: policy thieu truong moi thi dung mac dinh, policy custom thi theo custom", () => {
        const legacyPolicy = { freeThreshold: 250000, standardFee: 25000 };
        assert.equal(calculateDistanceShippingFee(5, legacyPolicy).fee, 25000);
        assert.equal(calculateDistanceShippingFee(1.7, legacyPolicy).fee, 15000);

        const custom = { perKmFee: 6000, minFee: 10000, maxFee: 30000 };
        assert.equal(calculateDistanceShippingFee(4, custom).fee, 24000);
        assert.equal(calculateDistanceShippingFee(0.5, custom).fee, 10000);
        assert.equal(calculateDistanceShippingFee(10, custom).fee, 30000);

        const inverted = { perKmFee: 5000, minFee: 20000, maxFee: 10000 };
        assert.equal(calculateDistanceShippingFee(50, inverted).fee, 20000);
    });

    it("TC-UNIT-SHIPKM-04: phi tam tinh trong gio hang van theo nguong mien phi cu", () => {
        assert.equal(calculateShippingFee(0), 0);
        assert.equal(calculateShippingFee(249999), SHIPPING_RULE.standardFee);
        assert.equal(calculateShippingFee(250000), 0);
    });

    it("TC-UNIT-SHIPKM-05: haversine + he so duong bo + lam tron km", () => {
        const district1 = { lat: 10.7769, lng: 106.7009 };
        const straight = haversineKm(SHOP_ORIGIN, district1);
        assert.ok(straight > 11 && straight < 14, `khoang cach thang phai ~12km, nhan ${straight}`);
        assert.equal(estimateRoadKm(SHOP_ORIGIN, district1), straight * ROAD_DISTANCE_FACTOR);
        assert.equal(haversineKm(SHOP_ORIGIN, SHOP_ORIGIN), 0);
        assert.equal(haversineKm(SHOP_ORIGIN, { lat: NaN, lng: 106 }), null);
        assert.equal(estimateRoadKm(null, district1), null);

        assert.equal(roundKm(7.249), 7.2);
        assert.equal(roundKm(7.25), 7.3);
        assert.equal(roundKm(0), 0);
        assert.equal(roundKm(-1), null);
        assert.equal(roundKm("abc"), null);

        assert.equal(isValidCoordinate({ lat: 10.8, lng: 106.7 }), true);
        assert.equal(isValidCoordinate({ lat: 91, lng: 106.7 }), false);
        assert.equal(isValidCoordinate({ lat: 10.8, lng: 181 }), false);
        assert.equal(isValidCoordinate(null), false);
    });

    it("TC-UNIT-SHIPKM-06: fallback khu vuc khong nham Quan 1 voi Quan 10/12, uu tien phuong", () => {
        assert.equal(findAreaPoint("12 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh").label, "Quận 1");
        assert.equal(findAreaPoint("Quận 12, TP. Hồ Chí Minh").label, "Quận 12");
        assert.equal(findAreaPoint("Q.10, TP. Hồ Chí Minh").label, "Quận 10");
        assert.equal(findAreaPoint("q1, TP. Hồ Chí Minh").label, "Quận 1");
        assert.equal(findAreaPoint("200 Bình Thạnh, TP. Hồ Chí Minh").label, "Quận Bình Thạnh");
        assert.equal(findAreaPoint("77 Đ. Tân Lập 2, Phường Linh Chiểu, Thành phố Thủ Đức").label, "TP. Thủ Đức");
        assert.equal(findAreaPoint("Phường Long Trường, Thành phố Thủ Đức").label, "Phường Long Trường, TP. Thủ Đức");
        assert.equal(findAreaPoint("1 Võ Văn Ngân, Phường Linh Chiểu, Thành phố Thủ Đức").label, "TP. Thủ Đức");
        assert.equal(findAreaPoint(""), null);
        assert.equal(findAreaPoint("Hoàn Kiếm, Hà Nội"), null);
    });
});