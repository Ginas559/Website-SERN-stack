const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const bookService = require("../../src/services/bookService");
const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("API: semantic book search", () => {
    it("validates the request and rejects unsupported pagination or sorting fields", async () => {
        const invalidRequests = [
            {},
            { query: "   " },
            { query: "backend", topK: 21 },
            { query: "backend", minPrice: 200, maxPrice: 100 },
            { query: "backend", page: 2 },
            { query: "backend", sort: "newest" },
        ];

        for (const payload of invalidRequests) {
            const response = await request(app)
                .post("/api/books/semantic-search")
                .send(payload);
            assert.equal(response.status, 400);
        }
    });

    it("is public and returns the semantic service result", async () => {
        let received;
        stubs.stub(bookService, "getSemanticClientBooks", async (body) => {
            received = body;
            return {
                books: [{ id: 12, similarityScore: 0.91 }],
                total: 1,
                page: 1,
                limit: 5,
                totalPages: 1,
                priceRange: { min: 0, max: 500000 },
            };
        });

        const response = await request(app)
            .post("/api/books/semantic-search")
            .send({
                query: " backend ",
                topK: "5",
                categoryId: "2",
            });

        assert.equal(response.status, 200);
        assert.equal(received.query, "backend");
        assert.equal(received.topK, 5);
        assert.equal(received.categoryId, 2);
        assert.equal(response.body.books[0].similarityScore, 0.91);
    });
});
