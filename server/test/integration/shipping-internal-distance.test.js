const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const ghnService = require("../../src/services/ghnService");
const storePolicyService = require("../../src/services/storePolicyService");
const shippingDistanceService = require("../../src/services/shippingDistanceService");

const stubs = createStubManager();
const originalFetch = global.fetch;
const originalGhnToken = process.env.GHN_TOKEN;

const INTERNAL_PAYLOAD = {
    provinceId: 202,
    toDistrictId: 3695,
    toWardCode: "90737",
    address: "77 Đ. Tân Lập 2, Phường Linh Chiểu, Thành phố Thủ Đức, TP. Hồ Chí Minh"
};

const FULL_POLICY = { freeThreshold: 250000, standardFee: 25000, perKmFee: 5000, minFee: 15000, maxFee: 40000 };

function stubGhnMasterData() {
    global.fetch = async (url) => {
        const target = String(url);
        if (target.includes("/master-data/province")) {
            return { ok: true, json: async () => ({ code: 200, data: [{ ProvinceID: 202, ProvinceName: "TP. Hồ Chí Minh", CountryID: 216, Code: "HCM" }] }) };
        }
        if (target.includes("/master-data/district")) {
            return { ok: true, json: async () => ({ code: 200, data: [{ DistrictID: 3695, DistrictName: "Thành phố Thủ Đức", ProvinceID: 202, Code: "TD" }] }) };
        }
        if (target.includes("/master-data/ward")) {
            return { ok: true, json: async () => ({ code: 200, data: [{ WardCode: "90737", WardName: "Phường Linh Chiểu", DistrictID: 3695 }] }) };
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
    it("TC-INT-SHIPKM-01: 1.7km thi thu san 15000d, 7.2km thi 36000d, 14.2km thi tran 40000d", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);

        stubDistance({ distanceKm: 1.7, durationMin: 3, source: "OSRM", isApproximate: false, customerLocation: { lat: 10.84, lng: 106.78 } });
        const near = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(near.deliveryType, "INTERNAL");
        assert.equal(near.shippingFee, 15000);
        assert.equal(near.distanceKm, 1.7);
        assert.equal(near.distanceSource, "OSRM");
        assert.equal(near.isFreeShipping, false);

        stubDistance({ distanceKm: 7.2, durationMin: 12, source: "OSRM", isApproximate: false, customerLocation: null });
        assert.equal((await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 })).shippingFee, 36000);

        stubDistance({ distanceKm: 14.2, durationMin: 20, source: "OSRM", isApproximate: true, customerLocation: null });
        const far = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(far.shippingFee, 40000);
        assert.equal(far.isDistanceApproximate, true);
    });

    it("TC-INT-SHIPKM-02: khong do duoc quang duong thi dung phi tieu chuan, khong chan bao gia", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);
        stubDistance({ distanceKm: null, durationMin: null, source: null, isApproximate: false, customerLocation: null });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(quote.shippingFee, 25000);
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
    });

    it("TC-INT-SHIPKM-04: policy cu chi co 2 truong van ra phi theo km mac dinh", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        stubGhnMasterData();
        stubs.stub(storePolicyService, "getShippingPolicy", async () => ({ freeThreshold: 250000, standardFee: 25000 }));
        stubDistance({ distanceKm: 7.2, durationMin: 12, source: "OSRM", isApproximate: false, customerLocation: null });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 });
        assert.equal(quote.shippingFee, 36000);
        assert.equal(quote.perKmFee, 5000);
        assert.equal(quote.minFee, 15000);
        assert.equal(quote.maxFee, 40000);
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