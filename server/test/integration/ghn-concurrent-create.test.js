const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const ghnService = require("../../src/services/ghnService");

const originalFetch = global.fetch;
const originalGhnToken = process.env.GHN_TOKEN;

afterEach(() => {
    global.fetch = originalFetch;
    if (originalGhnToken === undefined) {
        delete process.env.GHN_TOKEN;
    } else {
        process.env.GHN_TOKEN = originalGhnToken;
    }
});

describe("GHN concurrent shipping-order creation", () => {
    it("reuses the in-flight request for the same client order code", async () => {
        process.env.GHN_TOKEN = "test-ghn-token";
        let resolveFetch;
        let fetchCount = 0;
        global.fetch = () => {
            fetchCount += 1;
            return new Promise((resolve) => {
                resolveFetch = resolve;
            });
        };

        const payload = {
            toName: "Nguyen Van A",
            toPhone: "0901234567",
            toAddress: "1 Vo Van Ngan, Thu Duc",
            toWardCode: "20901",
            toDistrictId: 1451,
            clientOrderCode: "order-concurrent-test"
        };

        const firstRequest = ghnService.createShippingOrder(payload);
        const secondRequest = ghnService.createShippingOrder(payload);

        assert.equal(fetchCount, 1, "only one HTTP request should be sent to GHN");
        resolveFetch({
            ok: true,
            json: async () => ({ code: 200, data: { order_code: "TEST-GHN-001" } })
        });

        const [firstResult, secondResult] = await Promise.all([firstRequest, secondRequest]);
        assert.deepEqual(firstResult, { order_code: "TEST-GHN-001" });
        assert.deepEqual(secondResult, firstResult);
        assert.equal(fetchCount, 1);
    });
});
