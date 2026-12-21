const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const dbConfig = require("../../src/config/connectDB");
const stubs = createStubManager();

async function executeModelFindAll(modelPath, options) {
    const cachedModel = require.cache[modelPath];
    const queries = [];
    stubs.stub(dbConfig, "connectDB", async () => ({
        request: () => ({
            input() { return this; },
            async query(query) {
                queries.push(String(query));
                return { recordset: [] };
            },
        }),
    }));

    try {
        delete require.cache[modelPath];
        const freshModel = require(modelPath);
        await freshModel.findAll(options);
    } finally {
        stubs.restoreAll();
        delete require.cache[modelPath];
        if (cachedModel) require.cache[modelPath] = cachedModel;
    }

    return queries;
}

describe("Unit: newest-first listing order", () => {
    it("orders active and deleted categories by creation time then id", async () => {
        const categoryModelPath = require.resolve("../../src/models/categoryModel");

        const activeQueries = await executeModelFindAll(categoryModelPath, { includeDeleted: false });
        const deletedQueries = await executeModelFindAll(categoryModelPath, { includeDeleted: true });

        assert.equal(activeQueries.length, 1);
        assert.match(activeQueries[0], /WHERE isDelete = 0 ORDER BY createdAt DESC, id DESC$/);
        assert.doesNotMatch(activeQueries[0], /ORDER BY id DESC$/);

        assert.equal(deletedQueries.length, 1);
        assert.match(deletedQueries[0], /FROM dbo\.categories ORDER BY createdAt DESC, id DESC$/);
        assert.doesNotMatch(deletedQueries[0], /ORDER BY id DESC$/);
    });

    it("orders active and admin branches by creation time then id", async () => {
        const branchModelPath = require.resolve("../../src/models/branchModel");

        const activeQueries = await executeModelFindAll(branchModelPath, { activeOnly: true });
        const adminQueries = await executeModelFindAll(branchModelPath, { activeOnly: false });

        assert.equal(activeQueries.length, 1);
        assert.match(activeQueries[0], /WHERE isDelete = 0 AND is_active = 1 ORDER BY createdAt DESC, id DESC$/);
        assert.doesNotMatch(activeQueries[0], /is_default DESC/);

        assert.equal(adminQueries.length, 1);
        assert.match(adminQueries[0], /WHERE isDelete = 0 ORDER BY createdAt DESC, id DESC$/);
        assert.doesNotMatch(adminQueries[0], /is_default DESC/);
    });
});
