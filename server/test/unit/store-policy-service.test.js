const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const storePolicyService = require("../../src/services/storePolicyService");
const storePolicyModel = require("../../src/models/storePolicyModel");
const { SHIPPING_RULE } = require("../../src/utils/pricing");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
    storePolicyService.invalidateShippingPolicyCache();
});

describe("Unit: storePolicyService", () => {
    it("TC-UNIT-POL-01: getShippingPolicy đọc DB, dùng cache trong TTL và fallback về mặc định khi DB lỗi", async () => {
        let queryCount = 0;
        stubs.stub(storePolicyModel, "findByKeys", async () => {
            queryCount += 1;
            return [
                { policy_key: "shipping_standard_fee", policy_value: "30000", updatedAt: "2026-12-10T00:00:00.000Z" },
                { policy_key: "free_shipping_threshold", policy_value: "300000", updatedAt: "2026-12-11T00:00:00.000Z" },
                { policy_key: "shipping_per_km_fee", policy_value: "6000" },
                { policy_key: "shipping_min_fee", policy_value: "18000" },
                { policy_key: "shipping_max_fee", policy_value: "45000" },
            ];
        });

        const first = await storePolicyService.getShippingPolicy();
        const second = await storePolicyService.getShippingPolicy();
        assert.equal(queryCount, 1);
        assert.equal(first.standardFee, 30000);
        assert.equal(first.freeThreshold, 300000);
        assert.equal(first.perKmFee, 6000);
        assert.equal(first.minFee, 18000);
        assert.equal(first.maxFee, 45000);
        assert.equal(first.updatedAt, "2026-12-11T00:00:00.000Z");
        assert.deepEqual(second, first);

        // Khi bypassCache và DB lỗi -> fallback về SHIPPING_RULE mặc định
        stubs.stub(storePolicyModel, "findByKeys", async () => {
            throw new Error("DB down");
        });
        const fallback = await storePolicyService.getShippingPolicy({ bypassCache: true });
        assert.equal(fallback.standardFee, SHIPPING_RULE.standardFee);
        assert.equal(fallback.freeThreshold, SHIPPING_RULE.freeThreshold);
    });

    it("TC-UNIT-POL-02: ràng buộc maxFee >= minFee và bỏ qua giá trị âm/không hợp lệ trong DB", async () => {
        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "shipping_standard_fee", policy_value: "-100" },
            { policy_key: "shipping_min_fee", policy_value: "35000" },
            { policy_key: "shipping_max_fee", policy_value: "20000" },
        ]);

        const policy = await storePolicyService.getShippingPolicy({ bypassCache: true });
        assert.equal(policy.standardFee, SHIPPING_RULE.standardFee);
        assert.equal(policy.minFee, 35000);
        assert.equal(policy.maxFee, 35000);
    });

    it("TC-UNIT-POL-03: updateShippingPolicy validate biên và xóa cache sau khi cập nhật thành công", async () => {
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ standardFee: "", freeThreshold: 250000 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ standardFee: 25000.5, freeThreshold: 250000 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ standardFee: -1, freeThreshold: 250000 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ standardFee: 10000001, freeThreshold: 250000 }),
            (err) => err.statusCode === 400
        );

        let upserted = null;
        stubs.stub(storePolicyModel, "upsertPolicies", async (entries, adminUserId, expectedUpdatedAt) => {
            upserted = { entries, adminUserId, expectedUpdatedAt };
        });
        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "shipping_standard_fee", policy_value: "28000" },
            { policy_key: "free_shipping_threshold", policy_value: "280000" },
        ]);
        stubs.stub(storePolicyModel, "findAll", async () => [{ policy_key: "shipping_standard_fee" }]);

        const updated = await storePolicyService.updateShippingPolicy(
            { standardFee: 28000, freeThreshold: 280000, expectedUpdatedAt: "2026-12-10T00:00:00.000Z" },
            "admin-1"
        );
        assert.equal(upserted.adminUserId, "admin-1");
        assert.equal(upserted.entries.length, 2);
        assert.equal(updated.standardFee, 28000);
        assert.equal(updated.freeThreshold, 280000);

        const all = await storePolicyService.getAllPolicies();
        assert.equal(all.length, 1);
    });
});
