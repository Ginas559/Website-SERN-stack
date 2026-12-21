const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const bookModel = require("../../src/models/bookModel");
const cloudinaryService = require("../../src/services/cloudinaryService");
const branchInventoryModel = require("../../src/models/branchInventoryModel");
const dbConfig = require("../../src/config/connectDB");
const { sql } = dbConfig;

const stubs = createStubManager();
const originalConnectDB = dbConfig.connectDB;
let connectDBStub = originalConnectDB;

dbConfig.connectDB = () => connectDBStub();
delete require.cache[require.resolve("../../src/services/bookService")];
const bookService = require("../../src/services/bookService");

afterEach(() => {
    stubs.restoreAll();
    connectDBStub = originalConnectDB;
    dbConfig.connectDB = () => connectDBStub();
});

const validCreatePayload = {
    title: "Clean Code",
    author: "Robert C. Martin",
    isbn: "9780132350884",
    publisher: "Prentice Hall",
    publication_year: 2008,
    price: 100000,
    quantity: 10,
    discount: 10,
    categoryIds: [],
};

function stubSuccessfulCreate(overrides = {}) {
    stubs.stub(bookModel, "findByIsbn", async () => null);
    stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
    stubs.stub(bookModel, "create", async (payload) => ({ id: 41, ...payload }));
    stubs.stub(bookModel, "findById", async () => ({ id: 41, ...validCreatePayload, ...overrides }));
}

describe("Unit: book create/update validation", () => {
    it("sorts newest and oldest books by creation time rather than publication date", async () => {
        const modelPath = require.resolve("../../src/models/bookModel");
        const cachedModel = require.cache[modelPath];
        const queries = [];
        connectDBStub = async () => ({
            request: () => ({
                input() { return this; },
                async query(query) {
                    queries.push(query);
                    if (query.includes("COUNT(DISTINCT")) return { recordset: [{ total: 0 }] };
                    return { recordset: [] };
                },
            }),
        });

        try {
            delete require.cache[modelPath];
            const freshBookModel = require("../../src/models/bookModel");
            await freshBookModel.findAll({ sort: "newest", page: 1, limit: 10 });
            await freshBookModel.findAll({ sort: "oldest", page: 1, limit: 10 });
        } finally {
            delete require.cache[modelPath];
            if (cachedModel) require.cache[modelPath] = cachedModel;
        }

        const dataQueries = queries.filter((query) => query.includes("OFFSET @offset"));
        assert.equal(dataQueries.length, 2);
        assert.match(dataQueries[0], /ORDER BY b\.createdAt DESC, b\.id DESC/);
        assert.match(dataQueries[1], /ORDER BY b\.createdAt ASC, b\.id ASC/);
        assert.doesNotMatch(dataQueries[0], /ORDER BY b\.publication_date/);
        assert.doesNotMatch(dataQueries[1], /ORDER BY b\.publication_date/);
    });

    it("returns successful create snapshot without a post-commit lookup", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async (payload) => ({
            id: 41,
            ...payload,
            categories: [],
        }));
        stubs.stub(bookModel, "findById", async () => {
            throw new Error("post-commit lookup should not run");
        });

        const result = await bookService.createBook(validCreatePayload);
        assert.equal(result.id, 41);
        assert.equal(result.title, validCreatePayload.title);
        assert.deepEqual(result.categories, []);
    });

    it("does not convert an actual create database failure into success", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async () => {
            throw new Error("database create failed");
        });

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            /database create failed/
        );
    });

    it("accepts valid number and numeric string values", async () => {
        stubSuccessfulCreate();

        const numberResult = await bookService.createBook(validCreatePayload);
        assert.equal(numberResult.id, 41);

        stubs.restoreAll();
        stubSuccessfulCreate();

        const stringResult = await bookService.createBook({
            ...validCreatePayload,
            publication_year: "2008",
            price: "100000",
            quantity: "10",
            discount: "10",
        });
        assert.equal(stringResult.id, 41);
    });

    it("accepts a publication date within the selected publication year", async () => {
        let createdPayload = null;
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async (payload) => {
            createdPayload = payload;
            return { id: 41, ...payload };
        });

        const result = await bookService.createBook({
            ...validCreatePayload,
            publication_date: "2008-08-01",
        });

        assert.equal(result.id, 41);
        assert.equal(createdPayload.publication_year, 2008);
        assert.equal(createdPayload.publication_date, "2008-08-01");
    });

    it("rejects a publication date outside the selected publication year", async () => {
        await assert.rejects(
            () => bookService.createBook({
                ...validCreatePayload,
                publication_date: "2026-12-16",
            }),
            (error) => error.statusCode === 400 && error.message.includes("2008")
        );
    });

    it("requires a publication year when a publication date is provided", async () => {
        await assert.rejects(
            () => bookService.createBook({
                ...validCreatePayload,
                publication_year: null,
                publication_date: "2008-08-01",
            }),
            (error) => error.statusCode === 400
        );
    });

    it("rejects decimal, scientific, null, empty, boolean and non-number inputs", async () => {
        const invalidPriceValues = [100.5, "1e3", null, "", " ", true, "0x64", 2147483648];

        for (const price of invalidPriceValues) {
            await assert.rejects(
                () => bookService.createBook({ ...validCreatePayload, price }),
                (error) => error.statusCode === 400
            );
        }
    });

    it("rejects overflow and invalid integer values for quantity and discount", async () => {
        await assert.rejects(
            () => bookService.createBook({ ...validCreatePayload, quantity: 2147483648 }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => bookService.createBook({ ...validCreatePayload, discount: 100.5 }),
            (error) => error.statusCode === 400
        );
        await assert.rejects(
            () => bookService.createBook({ ...validCreatePayload, categoryIds: ["1.5"] }),
            (error) => error.statusCode === 400
        );
    });

    it("maps create database duplicate ISBN to 409", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => {
            return persist("https://example.com/book.png");
        });
        stubs.stub(bookModel, "create", async () => {
            const error = new Error('Cannot insert duplicate key row in object "dbo.books" with unique index "UX_books_isbn_active".');
            error.number = 2601;
            throw error;
        });

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            (error) => error.statusCode === 409 &&
                error.message === "ISBN này đã được gán cho một ấn phẩm đang kinh doanh."
        );
    });

    it("does not classify an unrelated unique constraint as duplicate ISBN", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async () => {
            const error = new Error('Cannot insert duplicate key row in object "dbo.books" with unique index "UX_books_title".');
            error.number = 2601;
            throw error;
        });

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            (error) => error.number === 2601 &&
                error.message.includes("UX_books_title") &&
                error.statusCode !== 409
        );
    });

    it("does not classify an unrelated SQL error as duplicate ISBN", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async () => {
            const error = new Error("Database timeout");
            error.number = 1205;
            throw error;
        });

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            (error) => error.number === 1205 && error.statusCode !== 409
        );
    });

    it("maps a 2627 create race on UX_books_isbn_active to 409", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async () => {
            const error = new Error("Violation of UNIQUE KEY constraint UX_books_isbn_active");
            error.number = 2627;
            throw error;
        });

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            (error) => error.statusCode === 409 &&
                error.message === "ISBN này đã được gán cho một ấn phẩm đang kinh doanh."
        );
    });

    it("rejects an active duplicate ISBN when creating", async () => {
        stubs.stub(bookModel, "findByIsbn", async () => ({ id: 99, isDelete: 0, isbn: validCreatePayload.isbn }));

        await assert.rejects(
            () => bookService.createBook(validCreatePayload),
            (error) => error.statusCode === 409
        );
    });

    it("allows creating with the ISBN of a soft-deleted book", async () => {
        let lookupOptions = null;
        stubs.stub(bookModel, "findByIsbn", async (isbn, options) => {
            lookupOptions = options;
            return null;
        });
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "create", async (payload) => ({ id: 41, ...payload }));
        stubs.stub(bookModel, "findById", async () => ({ id: 41, ...validCreatePayload }));

        const result = await bookService.createBook(validCreatePayload);
        assert.equal(result.id, 41);
        assert.deepEqual(lookupOptions, { includeDeleted: false });
    });

    it("returns 400 for a missing or hidden category ID", async () => {
        stubs.stub(sql, "Request", function Request() {
            return {
                input() {
                    return this;
                },
                query: async () => ({ recordset: [] }),
            };
        });

        await assert.rejects(
            () => bookModel.syncBookCategories({}, 41, [99]),
            (error) => error.statusCode === 400 &&
                error.message.includes("không tồn tại hoặc đã bị ẩn")
        );
    });

    it("rolls back book creation when category synchronization fails", async () => {
        const events = [];
        const fakeTransaction = function Transaction() {
            this.begin = async () => { events.push("begin"); };
            this.commit = async () => { events.push("commit"); };
            this.rollback = async () => { events.push("rollback"); };
        };
        stubs.stub(sql, "Transaction", fakeTransaction);
        stubs.stub(sql, "Request", function Request(transaction) {
            return {
                input() {
                    return this;
                },
                query: async (query) => {
                    if (String(query).includes("INSERT INTO dbo.books")) {
                        return { recordset: [{ id: 41, title: "Clean Code" }] };
                    }
                    if (String(query).includes("FROM dbo.categories")) {
                        return { recordset: [] };
                    }
                    throw new Error(`unexpected query: ${query}`);
                },
            };
        });
        stubs.stub(branchInventoryModel, "seedBookAcrossBranches", async () => {
            events.push("inventory");
        });
        connectDBStub = async () => ({});

        dbConfig.connectDB = () => connectDBStub();
        delete require.cache[require.resolve("../../src/models/bookModel")];
        const freshBookModel = require("../../src/models/bookModel");

        await assert.rejects(
            () => freshBookModel.create({
                title: "Clean Code",
                author: "Robert C. Martin",
                isbn: "9780132350884",
                publisher: "Prentice Hall",
                price: 100000,
                quantity: 10,
                discount: 10,
                categoryIds: [99],
            }),
            (error) => error.statusCode === 400
        );

        assert.deepEqual(events, ["begin", "rollback"]);
        assert.equal(events.includes("commit"), false);
        assert.equal(events.includes("inventory"), false);
    });

    it("allows an update to keep the same ISBN", async () => {
        stubs.stub(bookModel, "findById", async () => ({ id: 41, isDelete: 0, isbn: validCreatePayload.isbn }));
        stubs.stub(bookModel, "findByIsbn", async () => ({ id: 41, isDelete: 0, isbn: validCreatePayload.isbn }));
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "update", async () => ({ id: 41, ...validCreatePayload }));

        const result = await bookService.updateBook("41", { isbn: "9780132350884" });
        assert.equal(result.id, 41);
    });

    it("accepts an update whose publication date belongs to the selected year", async () => {
        stubs.stub(bookModel, "findById", async () => ({
            id: 41,
            isDelete: 0,
            publication_year: 2008,
            publication_date: null,
        }));
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        let updatedFields = null;
        stubs.stub(bookModel, "update", async (id, fields) => {
            updatedFields = fields;
            return { id: 41, ...fields };
        });

        const result = await bookService.updateBook("41", {
            publication_year: 2008,
            publication_date: "2008-08-01",
        });

        assert.equal(result.id, 41);
        assert.equal(updatedFields.publication_date, "2008-08-01");
    });

    it("rejects an update publication date outside the selected year", async () => {
        stubs.stub(bookModel, "findById", async () => ({
            id: 41,
            isDelete: 0,
            publication_year: 2008,
            publication_date: null,
        }));

        await assert.rejects(
            () => bookService.updateBook("41", {
                publication_year: 2008,
                publication_date: "2026-12-16",
            }),
            (error) => error.statusCode === 400 && error.message.includes("2008")
        );
    });

    it("rejects an update publication date when no publication year is available", async () => {
        stubs.stub(bookModel, "findById", async () => ({
            id: 41,
            isDelete: 0,
            publication_year: null,
            publication_date: null,
        }));

        await assert.rejects(
            () => bookService.updateBook("41", {
                publication_date: "2008-08-01",
            }),
            (error) => error.statusCode === 400
        );
    });

    it("rejects an update ISBN owned by another active book", async () => {
        stubs.stub(bookModel, "findById", async () => ({ id: 41, isDelete: 0, isbn: "9780132350884" }));
        stubs.stub(bookModel, "findByIsbn", async () => ({ id: 99, isDelete: 0, isbn: "9780132350884" }));

        await assert.rejects(
            () => bookService.updateBook("41", { isbn: "9780132350884" }),
            (error) => error.statusCode === 409
        );
    });

    it("maps an update database duplicate ISBN race to 409", async () => {
        stubs.stub(bookModel, "findById", async () => ({ id: 41, isDelete: 0, isbn: "9780132350884" }));
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => persist(null));
        stubs.stub(bookModel, "update", async () => {
            const error = new Error("Violation of UNIQUE KEY constraint UX_books_isbn_active");
            error.originalError = { info: { number: 2627 } };
            throw error;
        });

        await assert.rejects(
            () => bookService.updateBook("41", { isbn: "9780132350884" }),
            (error) => error.statusCode === 409
        );
    });

    it("rejects restoring a deleted book when another active book uses its ISBN", async () => {
        stubs.stub(bookModel, "findById", async () => ({
            id: 41,
            isDelete: 1,
            isbn: "9780132350884",
        }));
        stubs.stub(bookModel, "findByIsbn", async () => ({
            id: 99,
            isDelete: 0,
            isbn: "9780132350884",
        }));

        await assert.rejects(
            () => bookService.changeBookStatus("41", 0),
            (error) => error.statusCode === 409
        );
    });

    it("maps a restore database duplicate race to 409", async () => {
        stubs.stub(bookModel, "findById", async () => ({
            id: 41,
            isDelete: 1,
            isbn: "9780132350884",
        }));
        stubs.stub(bookModel, "findByIsbn", async () => null);
        stubs.stub(sql, "Transaction", function Transaction() {
            this.begin = async () => {};
            this.rollback = async () => {};
            this.commit = async () => {};
        });
        stubs.stub(bookModel, "restore", async () => {
            const error = new Error("Violation of UNIQUE KEY constraint UX_books_isbn_active");
            error.originalError = { info: { number: 2627 } };
            throw error;
        });
        connectDBStub = async () => ({});

        await assert.rejects(
            () => bookService.changeBookStatus("41", 0),
            (error) => error.statusCode === 409 &&
                error.message === "ISBN này đã được gán cho một ấn phẩm đang kinh doanh."
        );
    });
});
