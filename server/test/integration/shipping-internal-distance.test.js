const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const ghnService = require("../../src/services/ghnService");
const storePolicyService = require("../../src/services/storePolicyService");
const shippingDistanceService = require("../../src/services/shippingDistanceService");
const branchModel = require("../../src/models/branchModel");

const stubs = createStubManager();
const originalFetch = global.fetch;
const originalGhnToken = process.env.GHN_TOKEN;

const INTERNAL_PAYLOAD = {
    provinceId: 202,
    toDistrictId: 3695,
    toWardCode: "90737",
    address: "77 Đ. Tân Lập 2, Phường Linh Chiểu, Thành phố Thủ Đức, TP. Hồ Chí Minh",
    branchId: 7
};

const FULL_POLICY = { freeThreshold: 250000, perKmFee: 5000, minFee: 15000 };

function stubGhnMasterData() {
    stubs.stub(branchModel, "findById", async () => ({
        id: 7,
        address: "300 Dương Lộ Củ Chi",
        province_name: "TP. Hồ Chí Minh",
        district_name: "Huyện Củ Chi",
        ward_name: "Thị trấn Củ Chi",
        is_active: 1
    }));
    global.fetch = async (url) => {
        const target = String(url);
        if (target.includes("/master-data/province")) {
            return {
                ok: true,
                json: async () => ({
                    code: 200,
                    data: [
                        { ProvinceID: 1, ProvinceName: "Hà Nội", CountryID: 216, Code: "HN" },
                        { ProvinceID: 202, ProvinceName: "TP. Hồ Chí Minh", CountryID: 216, Code: "HCM" }
                    ]
                })
            };
        }
        if (target.includes("/master-data/district")) {
            const isHanoi = target.includes("province_id=1");
            return {
                ok: true,
                json: async () => ({
                    code: 200,
                    data: [{
                        DistrictID: isHanoi ? 1001 : 3695,
                        DistrictName: isHanoi ? "Ba Đình" : "Thành phố Thủ Đức",
                        ProvinceID: isHanoi ? 1 : 202,
                        Code: isHanoi ? "BD" : "TD"
                    }]
                })
            };
        }
        if (target.includes("/master-data/ward")) {
            const isHanoi = target.includes("district_id=1001");
            return {
                ok: true,
                json: async () => ({
                    code: 200,
                    data: [{
                        WardCode: isHanoi ? "10001" : "90737",
                        WardName: isHanoi ? "Phường Trúc Bạch" : "Phường Linh Chiểu",
                        DistrictID: isHanoi ? 1001 : 3695
                    }]
                })
            };
        }
        if (target.includes("/v2/shipping-order/fee")) {
            return { ok: true, json: async () => ({ code: 200, data: { total: 32000 } }) };
        }
        throw new Error(`Unexpected outbound request: ${target}`);
    };
}

function stubDistance(result) {
    stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async () => result);
}

afterEach(() => {
    stubs.restoreAll();
    global.fetch = originalFetch;
    if (originalGhnToken === undefined) {
        delete process.env.GHN_TOKEN;
    } else {
        process.env.GHN_TOKEN = originalGhnToken;
    }
});

describe("Integration: phi ship noi thanh lay theo quang duong", () => {
    it("TC-INT-SHIPKM-00: khong branchId thi reject truoc khi tinh khoang cach", async () => {
        let distanceCalls = 0;
        stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async () => {
            distanceCalls += 1;
            return { distanceKm: 4.2, durationMin: 8, source: "OSRM", isApproximate: false, customerLocation: null };
        });

        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, branchId: null }),
            (error) => error.statusCode === 400 && error.code === "BRANCH_NOT_AVAILABLE"
        );
        assert.equal(distanceCalls, 0);
    });

    it("TC-INT-SHIPKM-01: khong ep muc san, phi duoi 40000 va khong gioi han phi tren 40000", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);

        stubDistance({ distanceKm: 1.7, durationMin: 3, source: "OSRM", isApproximate: false, customerLocation: { lat: 10.84, lng: 106.78 } });
        const near = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(near.deliveryType, "INTERNAL");
        assert.equal(near.shippingFee, 8500);
        assert.equal(near.distanceKm, 1.7);
        assert.equal(near.distanceSource, "OSRM");
        assert.equal(near.isFreeShipping, false);

        stubDistance({ distanceKm: 7.2, durationMin: 12, source: "OSRM", isApproximate: false, customerLocation: null });
        assert.equal((await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 })).shippingFee, 36000);

        stubDistance({ distanceKm: 14.2, durationMin: 20, source: "OSRM", isApproximate: true, customerLocation: null });
        const far = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(far.shippingFee, 71000);
        assert.equal(far.distanceFee, 71000);
        assert.equal(Object.hasOwn(far, "maxFee"), false);
        assert.equal(far.isDistanceApproximate, true);
    });

    it("TC-INT-SHIPKM-02: khong do duoc quang duong thi dung phi tieu chuan, khong chan bao gia", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);
        stubDistance({ distanceKm: null, durationMin: null, source: null, isApproximate: false, customerLocation: null });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(quote.shippingFee, null);
        assert.equal(quote.distanceKm, null);
        assert.equal(quote.distanceFee, null);
    });

    it("TC-INT-SHIPKM-03: don dat nguong mien phi thi 0d du quang duong xa", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);
        stubDistance({ distanceKm: 25.4, durationMin: 35, source: "OSRM", isApproximate: false, customerLocation: null });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 300000 });
        assert.equal(quote.shippingFee, 0);
        assert.equal(quote.isFreeShipping, true);
        assert.equal(quote.distanceKm, 25.4);
        assert.equal(quote.distanceFee, 127000);
    });

    it("TC-INT-SHIPKM-04: policy thieu don gia/km bi tu choi thay vi ap dung gia mac dinh", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000 }));
        stubDistance({ distanceKm: 7.2, durationMin: 12, source: "OSRM", isApproximate: false, customerLocation: null });

        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 }),
            /per-kilometer shipping fee policy/
        );
    });

    it("TC-INT-SHIPKM-06: bao gia 10km dung don gia 6000d/km khong bi gioi han", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({
            ...FULL_POLICY,
            perKmFee: 6000
        }));
        stubDistance({ distanceKm: 10, durationMin: 20, source: "OSRM", isApproximate: false, customerLocation: null });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(quote.perKmFee, 6000);
        assert.equal(quote.shippingFee, 60000);
        assert.equal(quote.distanceFee, 60000);
        assert.equal(Object.hasOwn(quote, "maxFee"), false);
    });

    it("TC-INT-SHIPKM-07: bao gia noi thanh doc lai policy moi nhat", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubs.stub(branchModel, "findById", async () => ({
            id: 7,
            address: "300 Dương Lộ Củ Chi",
            province_name: "TP. Hồ Chí Minh",
            district_name: "Huyện Củ Chi",
            ward_name: "Thị trấn Củ Chi",
            is_active: 1
        }));
        stubs.stub(storePolicyService, "getShippingPolicy", async ({ bypassCache } = {}) => {
            assert.equal(bypassCache, true);
            return { ...FULL_POLICY, perKmFee: 6000 };
        });
        stubGhnMasterData();
        stubDistance({ distanceKm: 3, durationMin: 6, source: "OSRM", isApproximate: false, customerLocation: null });
        const internalQuote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(internalQuote.shippingFee, 18000);
        assert.equal(internalQuote.perKmFee, 6000);
    });

    it("TC-INT-SHIPKM-08: tinh phi GHN khong doc policy per-km noi thanh", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(branchModel, "findById", async () => ({
            id: 7,
            address: "300 Dương Lộ Củ Chi",
            province_name: "TP. Hồ Chí Minh",
            district_name: "Huyện Củ Chi",
            ward_name: "Thị trấn Củ Chi",
            is_active: 1
        }));
        stubs.stub(storePolicyService, "getShippingPolicy", async () => {
            throw new Error("Internal shipping policy should not be read for GHN.");
        });

        const quote = await ghnService.calculateShippingFee({
            provinceId: 1,
            toDistrictId: 1001,
            toWardCode: "10001",
            branchId: 7,
            orderTotal: 120000
        });

        assert.equal(quote.deliveryType, "GHN");
        assert.equal(quote.shippingFee, 32000);
    });

    it("TC-INT-SHIPKM-05: dia chi va ten phuong/quan duoc chuyen xuong bo tinh quang duong", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);

        let received = null;
        stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async (args) => {
            received = args;
            return { distanceKm: 2, durationMin: 4, source: "OSRM", isApproximate: false, customerLocation: null };
        });

        await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(received.address, INTERNAL_PAYLOAD.address);
        assert.equal(received.wardName, "Phường Linh Chiểu");
        assert.equal(received.districtName, "Thành phố Thủ Đức");
        assert.equal(received.provinceName, "TP. Hồ Chí Minh");
    });
});