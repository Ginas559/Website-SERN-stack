const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { runReconcile } = require("../../src/scripts/reconcileAiIndex");

function snapshot(overrides = {}) {
    return {
        source_book_count: 120,
        eligible_book_count: 118,
        excluded_books: [{ id: 7, reason: "missing_title" }],
        books: [{ id: 1, title: "Dune", description: null, author: null, publisher: null, publication_year: null, categories: [] }],
        ...overrides,
    };
}

describe("Unit: AI index reconcile script", () => {
    it("pushes the eligible catalog as a pruning full set", async () => {
        const calls = [];
        const report = await runReconcile({
            pool: {},
            sqlClient: {},
            collect: async () => snapshot(),
            client: { syncBooks: async (books, options) => {
                calls.push({ count: books.length, ...options });
                return { added: 0, updated: 1, unchanged: 117, removed: 1, errors: [], indexedBooks: 118, buildId: "b1", revision: 5 };
            } },
        });

        assert.deepEqual(calls, [{ count: 1, prune: true }]);
        assert.equal(report.eligibleBookCount, 118);
        assert.equal(report.excludedBookCount, 1);
        assert.equal(report.revision, 5);
        assert.equal(report.skipped, null);
    });

    it("refuses to prune an empty catalog", async () => {
        const calls = [];
        const report = await runReconcile({
            pool: {},
            sqlClient: {},
            collect: async () => snapshot({ books: [], eligible_book_count: 0 }),
            client: { syncBooks: async () => { calls.push(1); return {}; } },
        });

        assert.equal(report.skipped, "no_eligible_books");
        assert.equal(calls.length, 0);
    });
});
