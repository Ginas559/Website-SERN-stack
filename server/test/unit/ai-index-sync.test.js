const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { createAiIndexSync } = require("../../src/services/aiIndexSync");

function fakeClient(overrides = {}) {
    const calls = { upsert: [], remove: [], errors: [] };
    return {
        calls,
        upsertBook: async (book) => {
            calls.upsert.push(book);
            if (overrides.failUpsert?.includes(book.id)) {
                throw new Error("Gemini rejected the embedding request (HTTP 429).");
            }
            return { status: "added", indexedBooks: calls.upsert.length };
        },
        removeBook: async (bookId) => {
            calls.remove.push(bookId);
            if (overrides.missingOnRemove && bookId !== 1) {
                throw Object.assign(new Error("Book is not in the index."), {
                    statusCode: 404,
                    details: { status: 404 },
                });
            }
            return { status: "removed", indexedBooks: 0 };
        },
    };
}

function fakeModel({ bookRows = [], categoryRows = [], lookups = [] } = {}) {
    return {
        lookups,
        findAiRowsByIds: async (ids) => {
            lookups.push(ids);
            return {
                bookRows: bookRows.filter((row) => ids.includes(Number(row.id))),
                categoryRows: categoryRows.filter((row) => ids.includes(Number(row.book_id))),
            };
        },
    };
}

function row(id, fields = {}) {
    return {
        id,
        title: `Book ${id}`,
        description: `Description ${id}`,
        author: null,
        publisher: null,
        publication_year: 2020,
        isDelete: 0,
        ...fields,
    };
}

function build(options = {}) {
    const logger = { error: (...args) => logger.problems.push(args), problems: [] };
    const client = fakeClient(options.clientOverrides);
    const model = fakeModel(options.model);
    const sync = createAiIndexSync({
        client,
        model,
        enabled: options.enabled ?? true,
        delayMs: options.delayMs ?? 60000,
        maxAttempts: options.maxAttempts ?? 3,
        logger,
    });
    return { sync, client, model, logger };
}

describe("Unit: AI index change queue", () => {
    it("stays inert while sync is disabled", async () => {
        const { sync, model } = build({ enabled: false });

        assert.equal(sync.markBookDirty(7), false);
        assert.equal(sync.pendingCount(), 0);
        assert.deepEqual(await sync.flush(), { attempted: 0, upserted: 0, removed: 0, failed: [] });
        assert.equal(model.lookups.length, 0);
    });

    it("ignores unusable ids", () => {
        const { sync } = build();

        assert.equal(sync.markBookDirty("abc"), false);
        assert.equal(sync.markBookDirty(0), false);
        assert.equal(sync.markBookDirty(-3), false);
        assert.equal(sync.pendingCount(), 0);
    });

    it("coalesces repeated edits into one lookup", async () => {
        const { sync, client, model } = build({
            model: { bookRows: [row(1), row(4)], categoryRows: [] },
        });

        sync.markBookDirty(1);
        sync.markBookDirty(1);
        sync.markBookDirty("4");

        assert.equal(sync.pendingCount(), 2);
        const summary = await sync.flush();

        assert.deepEqual(model.lookups[0].sort((a, b) => a - b), [1, 4]);
        assert.equal(summary.attempted, 2);
        assert.deepEqual(client.calls.upsert.map((book) => book.id), [1, 4]);
        assert.equal(sync.pendingCount(), 0);
    });

    it("keeps the Python document contract: snake_case year and sorted categories", async () => {
        const { sync, client } = build({
            model: {
                bookRows: [row(1)],
                categoryRows: [
                    { book_id: 1, category_id: 9, category_name: "Văn học" },
                    { book_id: 1, category_id: 3, category_name: "Khoa học" },
                    { book_id: 1, category_id: 3, category_name: "Khoa học" },
                ],
            },
        });

        sync.markBookDirty(1);
        await sync.flush();

        assert.deepEqual(client.calls.upsert[0].categories, [
            { id: 3, name: "Khoa học" },
            { id: 9, name: "Văn học" },
        ]);
        assert.equal(client.calls.upsert[0].publication_year, 2020);
    });

    it("removes books that were archived, excluded or hard deleted", async () => {
        const { sync, client } = build({
            model: {
                bookRows: [row(1, { isDelete: 1 }), row(2, { title: "   " }), row(3)],
                categoryRows: [],
            },
        });

        [1, 2, 3, 99].forEach((id) => sync.markBookDirty(id));
        const summary = await sync.flush();

        assert.deepEqual(client.calls.upsert.map((book) => book.id), [3]);
        assert.deepEqual(client.calls.remove.sort((a, b) => a - b), [1, 2, 99]);
        assert.equal(summary.removed, 3);
        assert.deepEqual(summary.failed, []);
    });

    it("re-queues failed books and gives up after max attempts", async () => {
        const { sync, client, model, logger } = build({
            model: { bookRows: [row(5)], categoryRows: [] },
            clientOverrides: { failUpsert: [5] },
            maxAttempts: 2,
        });

        sync.markBookDirty(5);
        assert.equal(sync.pendingCount(), 1);
        await sync.flush();
        assert.equal(sync.pendingCount(), 1);

        await sync.flush();
        assert.equal(sync.pendingCount(), 1);

        await sync.flush();
        assert.equal(sync.pendingCount(), 0);
        assert.equal(client.calls.upsert.length, 3);
        assert.equal(model.lookups.length, 3);
        assert.equal(logger.problems.length, 1);
    });

    it("treats a missing index entry as a successful removal", async () => {
        const { sync, logger } = build({
            model: { bookRows: [row(1, { isDelete: 1 })], categoryRows: [] },
            clientOverrides: { missingOnRemove: true },
        });

        sync.markBookDirty(1);
        const summary = await sync.flush();

        assert.equal(summary.removed, 1);
        assert.deepEqual(summary.failed, []);
        assert.equal(logger.problems.length, 0);
    });

    it("re-queues every id when the catalog read itself fails", async () => {
        const logger = { error: (...args) => logger.problems.push(args), problems: [] };
        const sync = createAiIndexSync({
            client: fakeClient(),
            model: { findAiRowsByIds: async () => { throw new Error("DB pool exhausted"); } },
            enabled: true,
            delayMs: 60000,
            maxAttempts: 1,
            logger,
        });

        sync.markBookDirty(1);
        sync.markBookDirty(2);
        const summary = await sync.flush();

        assert.equal(summary.failed.length, 2);
        assert.equal(sync.pendingCount(), 2);

        await sync.flush();
        assert.equal(sync.pendingCount(), 0);
        assert.equal(logger.problems.length, 1);
    });

    it("does not let a failing book block the others", async () => {
        const { sync, client } = build({
            model: { bookRows: [row(1), row(2)], categoryRows: [] },
            clientOverrides: { failUpsert: [1] },
        });

        sync.markBookDirty(1);
        sync.markBookDirty(2);
        const summary = await sync.flush();

        assert.deepEqual(client.calls.upsert.map((book) => book.id), [1, 2]);
        assert.deepEqual(summary.failed, [{ bookId: 1, message: "Gemini rejected the embedding request (HTTP 429)." }]);
    });
});
