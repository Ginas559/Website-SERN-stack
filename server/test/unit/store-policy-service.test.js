const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const storePolicyService = require("../../src/services/storePolicyService");
const storePolicyModel = require("../../src/models/storePolicyModel");
const { sql } = require("../../src/config/connectDB");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
    storePolicyService.invalidateShippingPolicyCache();
});

describe("Unit: storePolicyModel optimistic concurrency", () => {
    function stubPolicySql(currentUpdatedAt, policyKey = "free_shipping_threshold") {
        class FakeTransaction {
            async begin() {}
            async commit() {}
            async rollback() {}
        }

        class FakeRequest {
            input() {
                return this;
            }
            async query(queryText) {
                if (queryText.includes("FROM dbo.store_policies") && queryText.includes("WHERE policy_key IN")) {
                    return {
                        recordset: [{
                            id: 1,
                            policy_key: policyKey,
                            policy_value: "250000",
                            value_type: "INT",
                            description: null,
                            updated_by: null,
                            createdAt: new Date("2026-12-10T00:00:00.000Z"),
                            updatedAt: new Date(currentUpdatedAt)
                        }]
                    };
                }
                if (queryText.includes("UPDATE dbo.store_policies")) {
                    return {
                        recordset: [{
                            id: 1,
                            policy_key: "free_shipping_threshold",
                            policy_value: "300000",
                            value_type: "INT",
                            description: null,
                            updated_by: null,
                            createdAt: new Date("2026-12-10T00:00:00.000Z"),
                            updatedAt: new Date("2026-12-15T11:30:00.000Z")
                        }]
                    };
                }
                throw new Error(`Unexpected SQL: ${queryText}`);
            }
        }

        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);
    }

    it("accepts the current timestamp and rejects a genuinely stale timestamp", async () => {
        stubPolicySql("2026-12-15T10:00:00.970Z");
        const updated = await storePolicyModel.upsertPolicies(
            [{
                policyKey: "free_shipping_threshold",
                policyValue: "300000",
                valueType: "INT",
                description: null
            }],
            null,
            "2026-12-15T10:00:00.970Z"
        );
        assert.equal(updated[0].policy_value, "300000");

        await assert.rejects(
            () => storePolicyModel.upsertPolicies(
                [{
                    policyKey: "free_shipping_threshold",
                    policyValue: "350000",
                    valueType: "INT",
                    description: null
                }],
                null,
                "2026-12-15T10:00:00.969Z"
            ),
            (error) => error.statusCode === 409
        );
    });

    it("compares policy timestamps across free threshold and per-kilometer rate", async () => {
        stubPolicySql("2026-12-15T10:00:00.970Z", "shipping_per_km_fee");

        const updated = await storePolicyModel.upsertPolicies(
            [{
                policyKey: "free_shipping_threshold",
                policyValue: "300000",
                valueType: "INT",
                description: null
            }],
            null,
            "2026-12-15T10:00:00.970Z",
            ["free_shipping_threshold", "shipping_per_km_fee"]
        );
        assert.equal(updated[0].policy_value, "300000");

        await assert.rejects(
            () => storePolicyModel.upsertPolicies(
                [{
                    policyKey: "free_shipping_threshold",
                    policyValue: "350000",
                    valueType: "INT",
                    description: null
                }],
                null,
                "2026-12-15T10:00:00.969Z",
                ["free_shipping_threshold", "shipping_per_km_fee"]
            ),
            (error) => error.statusCode === 409
        );
    });
});

describe("Unit: storePolicyService", () => {
    it("TC-UNIT-POL-01: getShippingPolicy đọc DB, dùng cache trong TTL và báo lỗi khi DB lỗi", async () => {
        let queryCount = 0;
        let perKmFee = "6000";
        stubs.stub(storePolicyModel, "findByKeys", async () => {
            queryCount += 1;
            return [
                { policy_key: "free_shipping_threshold", policy_value: "300000", updatedAt: "2026-12-11T00:00:00.000Z" },
                { policy_key: "shipping_per_km_fee", policy_value: perKmFee, updatedAt: "2026-12-12T00:00:00.000Z" },
                { policy_key: "shipping_min_fee", policy_value: "18000" },
            ];
        });

        const first = await storePolicyService.getShippingPolicy();
        const second = await storePolicyService.getShippingPolicy();
        assert.equal(queryCount, 1);
        assert.equal(first.freeThreshold, 300000);
        assert.equal(first.perKmFee, 6000);
        assert.equal(first.minFee, 18000);
        assert.equal(Object.hasOwn(first, "maxFee"), false);
        assert.equal(first.updatedAt, "2026-12-12T00:00:00.000Z");
        assert.deepEqual(second, first);

        perKmFee = "7000";
        const refreshed = await storePolicyService.getShippingPolicy({ bypassCache: true });
        assert.equal(queryCount, 2);
        assert.equal(refreshed.perKmFee, 7000);

        stubs.stub(storePolicyModel, "findByKeys", async () => {
            throw new Error("DB down");
        });

        await assert.rejects(
            () => storePolicyService.getShippingPolicy({ bypassCache: true }),
            /DB down/
        );
    });

    it("TC-UNIT-POL-02: đọc mức phí tối thiểu và không trả policy giới hạn tối đa", async () => {
        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "shipping_per_km_fee", policy_value: "5000" },
            { policy_key: "shipping_min_fee", policy_value: "35000" },
        ]);

        const policy = await storePolicyService.getShippingPolicy({ bypassCache: true });
        assert.equal(policy.minFee, 35000);
        assert.equal(policy.perKmFee, 5000);
        assert.equal(Object.hasOwn(policy, "maxFee"), false);

        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "free_shipping_threshold", policy_value: "250000" },
        ]);
        await assert.rejects(
            () => storePolicyService.getShippingPolicy({ bypassCache: true }),
            (error) => error.statusCode === 503
        );
    });

    it("TC-UNIT-POL-03: updateShippingPolicy validate ngưỡng miễn phí và giữ hành vi cập nhật hiện tại", async () => {
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ freeThreshold: "" }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ freeThreshold: 250000.5 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => storePolicyService.updateShippingPolicy({ freeThreshold: -1 }),
            (err) => err.statusCode === 400
        );

        let upserted = null;
        stubs.stub(storePolicyModel, "upsertPolicies", async (entries, adminUserId, expectedUpdatedAt) => {
            upserted = { entries, adminUserId, expectedUpdatedAt };
        });
        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "free_shipping_threshold", policy_value: "280000" },
            { policy_key: "shipping_per_km_fee", policy_value: "5000" },
        ]);
        stubs.stub(storePolicyModel, "findAll", async () => [{ policy_key: "free_shipping_threshold" }]);

        const updated = await storePolicyService.updateShippingPolicy(
            { freeThreshold: 280000, expectedUpdatedAt: "2026-12-10T00:00:00.000Z" },
            "admin-1"
        );
        assert.equal(upserted.adminUserId, "admin-1");
        assert.equal(upserted.entries.length, 1);
        assert.equal(updated.freeThreshold, 280000);

        const all = await storePolicyService.getAllPolicies();
        assert.equal(all.length, 1);
    });

    it("TC-UNIT-POL-04: updates perKmFee independently and rejects invalid rates", async () => {
        for (const perKmFee of [0, -1, 6000.5, 1000001]) {
            await assert.rejects(
                () => storePolicyService.updateShippingPolicy({ perKmFee }),
                (error) => error.statusCode === 400
            );
        }

        let upsertedEntries = null;
        let checkedConcurrencyKeys = null;
        stubs.stub(storePolicyModel, "upsertPolicies", async (entries, _adminUserId, _expectedUpdatedAt, keys) => {
            upsertedEntries = entries;
            checkedConcurrencyKeys = keys;
        });
        stubs.stub(storePolicyModel, "findByKeys", async () => [
            { policy_key: "free_shipping_threshold", policy_value: "250000" },
            { policy_key: "shipping_per_km_fee", policy_value: "6000" },
        ]);

        const updated = await storePolicyService.updateShippingPolicy(
            { perKmFee: 6000, expectedUpdatedAt: "2026-12-15T10:00:00.000Z" },
            "admin-1"
        );

        assert.equal(upsertedEntries.length, 1);
        assert.deepEqual(upsertedEntries[0], {
            policyKey: "shipping_per_km_fee",
            policyValue: "6000",
            valueType: "INT",
            description: "Phí giao nội thành trên mỗi km quãng đường (VNĐ/km)"
        });
        assert.deepEqual(checkedConcurrencyKeys, ["free_shipping_threshold", "shipping_per_km_fee"]);
        assert.equal(updated.perKmFee, 6000);
    });
});
