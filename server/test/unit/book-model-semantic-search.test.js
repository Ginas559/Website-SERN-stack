const { describe, it, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const dbConfig = require("../../src/config/connectDB");
const originalConnectDB = dbConfig.connectDB;
const executedQueries = [];
const capturedInputs = [];

class FakeRequest {
    input(name, _type, value) {
        capturedInputs.push({ name, value });
        return this;
    }

    async query(query) {
        executedQueries.push(query);
        if (query.includes("COUNT(DISTINCT b.id)")) {
            return { recordset: [{ total: query.includes("1 = 0") ? 0 : 1 }] };
        }
        if (query.includes("SELECT b.id")) {
            return {
                recordset: query.includes("1 = 0")
                    ? []
                    : [{
                        id: 12,
                        title: "Backend book",
                        author: "Author",
                        price: 100,
                        quantity: 3,
                        discount: 0,
                    }],
            };
        }
        if (query.includes("FROM dbo.categories")) {
            return { recordset: [] };
        }
        if (query.includes("SELECT ISNULL(MIN(")) {
            return { recordset: [{ minPrice: 0, maxPrice: 1000 }] };
        }
        return { recordset: [] };
    }
}

const fakePool = { request: () => new FakeRequest() };
dbConfig.connectDB = async () => fakePool;
delete require.cache[require.resolve("../../src/models/bookModel")];
const bookModel = require("../../src/models/bookModel");

afterEach(() => {
    executedQueries.length = 0;
    capturedInputs.length = 0;
});

describe("Unit: public book batch lookup for semantic candidates", () => {
    it("parameterizes bounded candidate IDs in one books query", async () => {
        const result = await bookModel.findClientBooksByIds([12, 34], {
            page: 1,
            limit: 2,
            minPrice: 50,
            maxPrice: 500,
        });

        const booksQuery = executedQueries.find((query) => query.includes("SELECT b.id"));
        assert.match(booksQuery, /b\.id IN \(@candidateBookId0, @candidateBookId1\)/);
        assert.deepEqual(
            capturedInputs.filter(({ name }) => name.startsWith("candidateBookId")),
            [
                { name: "candidateBookId0", value: 12 },
                { name: "candidateBookId1", value: 34 },
            ]
        );
        assert.equal(executedQueries.filter((query) => query.includes("SELECT b.id")).length, 1);
        assert.deepEqual(result.books.map((book) => book.id), [12]);
    });

    it("returns no rows for an empty candidate list", async () => {
        const result = await bookModel.findClientBooksByIds([], {
            page: 1,
            limit: 5,
        });

        const booksQuery = executedQueries.find((query) => query.includes("SELECT b.id"));
        assert.match(booksQuery, /1 = 0/);
        assert.deepEqual(result.books, []);
        assert.equal(result.total, 0);
    });

    it("rejects IDs outside the bounded SQL Server integer list", async () => {
        await assert.rejects(
            () => bookModel.findClientBooksByIds([1, 1]),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => bookModel.findClientBooksByIds([2147483648]),
            (error) => error.statusCode === 400
        );
    });
});

after(() => {
    dbConfig.connectDB = originalConnectDB;
    delete require.cache[require.resolve("../../src/models/bookModel")];
});
