const { describe, it, before, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();
process.env.SEMANTIC_SEARCH_RATE_LIMIT_MAX = "3";
process.env.SEMANTIC_SEARCH_RATE_LIMIT_WINDOW_MS = "60000";

const app = require("../../src/app");
const bookService = require("../../src/services/bookService");

const stubs = createStubManager();

before(async () => {
    stubs.stub(bookService, "getSemanticClientBooks", async () => ({
        books: [],
        total: 0,
        page: 1,
        limit: 5,
        totalPages: 1,
        priceRange: { min: 0, max: 500000 },
    }));
});

afterEach(() => stubs.restoreAll());

describe("API: semantic search rate limit", () => {
    it("returns 429 with Retry-After once the per-window budget is spent", async () => {
        for (let attempt = 1; attempt <= 3; attempt += 1) {
            const response = await request(app)
                .post("/api/books/semantic-search")
                .send({ query: `backend books ${attempt}` });
            assert.equal(response.status, 200, `attempt ${attempt} must pass`);
        }

        const blocked = await request(app)
            .post("/api/books/semantic-search")
            .send({ query: "backend books 4" });

        assert.equal(blocked.status, 429);
        assert.match(blocked.body.message, /quá nhiều yêu cầu/);
        assert.ok(Number(blocked.headers["retry-after"]) >= 1);
    });
});
