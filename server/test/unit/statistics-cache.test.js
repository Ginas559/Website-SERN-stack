const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const { createTtlCache } = require("../../src/utils/ttlCache");
const { statsCache } = require("../../src/utils/statsCache");
const statisticsModel = require("../../src/models/statisticsModel");
const statisticsService = require("../../src/services/statisticsService");
const orderModel = require("../../src/models/orderModel");

const stubs = createStubManager();

beforeEach(() => {
    statsCache.invalidateAll();
});

afterEach(() => stubs.restoreAll());

describe("Unit: TTL cache helper", () => {
    it("serves miss then hit, expires after ttl, and clears on invalidateAll", () => {
        let clock = 1000;
        const cache = createTtlCache({ ttlMs: 500, now: () => clock });

        assert.equal(cache.get("k"), undefined);
        cache.set("k", "v1");
        assert.equal(cache.get("k"), "v1");

        clock += 499;
        assert.equal(cache.get("k"), "v1");

        clock += 2;
        assert.equal(cache.get("k"), undefined);

        cache.set("k", "v2");
        cache.invalidateAll();
        assert.equal(cache.get("k"), undefined);
    });
});

describe("Unit: statistics service response cache", () => {
    it("caches getOverview per branchId, expires on ttl, and refetches after invalidateAll", async () => {
        let calls = 0;
        stubs.stub(statisticsModel, "getOverviewMetrics", async ({ branchId }) => {
            calls += 1;
            return { branchId, calls, reviews: {} };
        });

        const first = await statisticsService.getOverview({ branchId: 1 });
        const second = await statisticsService.getOverview({ branchId: 1 });
        assert.equal(first, second);
        assert.equal(calls, 1);

        await statisticsService.getOverview({ branchId: 2 });
        assert.equal(calls, 2, "khác branchId phải là khóa cache khác nhau");

        const realNow = Date.now;
        stubs.stub(Date, "now", () => realNow() + 61_000);
        await statisticsService.getOverview({ branchId: 1 });
        assert.equal(calls, 3, "hết hạn TTL phải query lại model");
        stubs.restoreAll();
        stubs.stub(statisticsModel, "getOverviewMetrics", async ({ branchId }) => {
            calls += 1;
            return { branchId, calls, reviews: {} };
        });

        statisticsService.invalidateStatsCache();
        await statisticsService.getOverview({ branchId: 2 });
        assert.equal(calls, 4, "invalidateAll phải xóa toàn bộ khóa");
    });

    it("invalidates automatically when an order is created or its status changes", async () => {
        let overviewCalls = 0;
        stubs.stub(statisticsModel, "getOverviewMetrics", async () => {
            overviewCalls += 1;
            return { reviews: {} };
        });

        class FakeRequest {
            constructor() {
                this.inputs = new Map();
            }
            input(name, _type, value) {
                this.inputs.set(name, value);
                return this;
            }
            async query() {
                return { recordset: [{ id: "order-1", status: 3 }] };
            }
        }
        stubs.stub(sql, "connect", async () => ({}));
        stubs.stub(sql, "Request", FakeRequest);

        await statisticsService.getOverview({ branchId: null });
        assert.equal(overviewCalls, 1);
        await statisticsService.getOverview({ branchId: null });
        assert.equal(overviewCalls, 1, "trước khi có write phải dùng cache");

        await orderModel.create({ id: "order-1", userId: "user-1", total: 100, total_quantity: 1 });
        await statisticsService.getOverview({ branchId: null });
        assert.equal(overviewCalls, 2, "tạo đơn phải invalidate cache thống kê");

        await statisticsService.getOverview({ branchId: null });
        assert.equal(overviewCalls, 2);

        await orderModel.updateStatus("order-1", 4, 3);
        await statisticsService.getOverview({ branchId: null });
        assert.equal(overviewCalls, 3, "đổi trạng thái đơn (hoàn thành/hủy) phải invalidate cache");
    });
});
