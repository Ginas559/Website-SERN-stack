const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const dbConfig = require("../../src/config/connectDB");
const { sql } = dbConfig;
const stubs = createStubManager();
stubs.stub(dbConfig, "connectDB", async () => ({}));
const flashSaleModel = require("../../src/models/flashSaleModel");

afterEach(() => stubs.restoreAll());

function stubTransaction({ overlapRows = [], updateRows = [{ id: 1, is_deleted: false }] } = {}) {
    const queries = [];
    const transaction = {
        begin: async () => {},
        commit: async () => {},
        rollback: async () => {},
    };
    class FakeRequest {
        constructor(executor) { this.executor = executor; this.inputs = {}; }
        input(name, _type, value) { this.inputs[name] = value; return this; }
        async query(query) {
            queries.push(query);
            if (String(query).includes("sp_getapplock")) return { recordset: [] };
            if (String(query).includes("overlapping_name")) return { recordset: overlapRows };
            if (String(query).includes("UPDATE dbo.flash_sales")) return { recordset: updateRows };
            return { recordset: [] };
        }
    }
    stubs.stub(sql, "Transaction", function Transaction() { return transaction; });
    stubs.stub(sql, "Request", FakeRequest);
    return { queries, transaction };
}

describe("Flash Sale overlap protection", () => {
    it("does not restore a hidden campaign if its book now overlaps an active campaign", async () => {
        const { queries } = stubTransaction({
            overlapRows: [{ id: 1, name: "Hidden campaign", overlapping_name: "Current campaign" }],
        });
        await assert.rejects(
            () => flashSaleModel.changeStatus(1, false),
            (error) => error.statusCode === 409
                && error.code === "FLASH_SALE_OVERLAP"
                && /Current campaign/.test(error.message)
        );
        assert.equal(queries.some((query) => String(query).includes("UPDATE dbo.flash_sales")), false);
    });

    it("restores a hidden campaign when no active campaign overlaps", async () => {
        const { queries } = stubTransaction({ overlapRows: [], updateRows: [{ id: 2, is_deleted: false }] });
        const result = await flashSaleModel.changeStatus(2, false);
        assert.equal(result.id, 2);
        assert.equal(queries.some((query) => String(query).includes("UPDATE dbo.flash_sales")), true);
    });
});
