const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { createAiIndexClient, isBookDocument } = require("../../src/services/aiIndexClient");

const book = {
    id: 12,
    title: "Dune",
    description: "Tiểu thuyết",
    author: "Frank Herbert",
    publisher: "Ace",
    publication_year: 2020,
    categories: [{ id: 1, name: "Khoa học viễn tưởng" }],
};

function response(status, payload) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload,
    };
}

function clientWith(status, payload, extra = {}) {
    const calls = [];
    const client = createAiIndexClient({
        baseUrl: "http://127.0.0.1:8001/",
        timeoutMs: 200,
        token: "secret-token",
        fetchImpl: async (url, options) => {
            calls.push({ url, options });
            return response(status, payload);
        },
        ...extra,
    });
    return { client, calls };
}

describe("Unit: AI index write client", () => {
    it("accepts only the document shape the Python service normalizes", () => {
        assert.equal(isBookDocument(book), true);
        assert.equal(isBookDocument({ ...book, id: "12" }), false);
        assert.equal(isBookDocument({ ...book, title: "  " }), false);
        assert.equal(isBookDocument({ ...book, description: 42 }), false);
        assert.equal(isBookDocument({ ...book, publication_year: 99999 }), false);
        assert.equal(isBookDocument({ ...book, categories: [{ id: 1 }] }), true);
        assert.equal(isBookDocument({ ...book, categories: "sci-fi" }), false);
    });

    it("posts the book document with the bearer token", async () => {
        const { client, calls } = clientWith(200, {
            status: "added",
            indexedBooks: 119,
            buildId: "b1",
            revision: 3,
        });

        const result = await client.upsertBook(book);

        assert.equal(calls[0].url, "http://127.0.0.1:8001/index/books");
        assert.equal(calls[0].options.method, "POST");
        assert.equal(calls[0].options.headers.Authorization, "Bearer secret-token");
        assert.deepEqual(JSON.parse(calls[0].options.body), { book });
        assert.equal(result.indexedBooks, 119);
    });

    it("deletes a single book by id", async () => {
        const { client, calls } = clientWith(200, {
            status: "removed",
            indexedBooks: 117,
            buildId: "b1",
            revision: 4,
        });

        await client.removeBook("12");

        assert.equal(calls[0].url, "http://127.0.0.1:8001/index/books/12");
        assert.equal(calls[0].options.method, "DELETE");
        assert.equal(calls[0].options.body, undefined);
    });

    it("sends the prune flag when syncing the full catalog", async () => {
        const { client, calls } = clientWith(200, {
            added: 1,
            updated: 2,
            unchanged: 110,
            removed: 3,
            errors: [],
            indexedBooks: 113,
            buildId: "b1",
            revision: 9,
        });

        const report = await client.syncBooks([book], { prune: true });

        assert.deepEqual(JSON.parse(calls[0].options.body), { books: [book], prune: true });
        assert.equal(report.removed, 3);
    });

    it("reads fingerprints for reconciliation", async () => {
        const { client, calls } = clientWith(200, {
            model: "gemini-embedding-2",
            dimension: 768,
            buildId: "b1",
            revision: 2,
            indexedBooks: 2,
            updatedAt: "2026-12-22T00:00:00+00:00",
            writable: true,
            fingerprints: { 12: "a".repeat(64) },
        });

        const state = await client.getState();

        assert.equal(calls[0].url, "http://127.0.0.1:8001/index/state");
        assert.equal(state.indexedBooks, 2);
    });

    it("gives a full catalog sync longer than the single-document budget", async () => {
        let syncSignal = null;
        const client = createAiIndexClient({
            baseUrl: "http://127.0.0.1:8001",
            timeoutMs: 20,
            syncTimeoutMs: 500,
            token: "secret-token",
            fetchImpl: async (url, options) => {
                syncSignal = options.signal;
                await new Promise((resolve) => setTimeout(resolve, 60));
                return response(200, {
                    added: 1,
                    updated: 0,
                    unchanged: 0,
                    removed: 0,
                    errors: [],
                    indexedBooks: 1,
                    buildId: "b1",
                    revision: 1,
                });
            },
        });

        await client.syncBooks([book], { prune: true });

        assert.equal(syncSignal.aborted, false);
    });

    it("refuses every call while the internal token is missing", async () => {
        const calls = [];
        const client = createAiIndexClient({
            baseUrl: "http://127.0.0.1:8001",
            timeoutMs: 50,
            token: "",
            fetchImpl: async () => {
                calls.push(1);
                return response(200, {});
            },
        });

        await assert.rejects(client.upsertBook(book), (error) => {
            assert.equal(error.statusCode, 503);
            assert.equal(error.code, "AI_INDEX_TOKEN_MISSING");
            return true;
        });
        assert.equal(calls.length, 0);
    });

    it("rejects invalid payloads before they reach the service", async () => {
        const { client, calls } = clientWith(200, {});

        await assert.rejects(client.upsertBook({ id: 1 }), (error) => {
            assert.equal(error.statusCode, 422);
            assert.equal(error.code, "AI_INDEX_BOOK_INVALID");
            return true;
        });
        await assert.rejects(client.syncBooks([]), (error) => {
            assert.equal(error.code, "AI_INDEX_BOOKS_INVALID");
            return true;
        });
        assert.equal(calls.length, 0);
    });

    it("surfaces the service status code for rejected writes", async () => {
        const { client } = clientWith(422, { detail: "Book ID 5 has no valid title." });

        await assert.rejects(client.removeBook(5), (error) => {
            assert.equal(error.statusCode, 422);
            assert.equal(error.details.status, 422);
            assert.match(error.message, /no valid title/);
            return true;
        });
    });

    it("maps transport failures to service errors", async () => {
        const client = createAiIndexClient({
            baseUrl: "http://127.0.0.1:8001",
            timeoutMs: 50,
            token: "secret-token",
            fetchImpl: async () => {
                throw new TypeError("connection refused");
            },
        });

        await assert.rejects(client.getState(), (error) => {
            assert.equal(error.statusCode, 503);
            assert.equal(error.code, "AI_SERVICE_UNAVAILABLE");
            return true;
        });
    });

    it("rejects a malformed mutation response", async () => {
        const { client } = clientWith(200, { status: "added", indexedBooks: "many" });

        await assert.rejects(client.upsertBook(book), (error) => {
            assert.equal(error.code, "AI_SERVICE_INVALID_RESPONSE");
            return true;
        });
    });
});
