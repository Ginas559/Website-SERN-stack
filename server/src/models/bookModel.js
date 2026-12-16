const { sql, connectDB } = require("../config/connectDB");
const branchInventoryModel = require("./branchInventoryModel");
const AppError = require("../utils/AppError");
const { MAX_INT32 } = require("../constants/sqlFragments");
const { buildPage } = require("../utils/pagination");

const bookColumns = "id, title, author, isbn, publisher, publication_year, edition, price, description, image, publication_date, createdAt, updatedAt, isDelete, quantity, discount, purchase_price";
const publicBookColumns = "id, title, author, isbn, publisher, publication_year, edition, price, description, image, publication_date, quantity, discount";
const insertedBookColumns = "INSERTED.id, INSERTED.title, INSERTED.author, INSERTED.isbn, INSERTED.publisher, INSERTED.publication_year, INSERTED.edition, INSERTED.price, INSERTED.description, INSERTED.image, INSERTED.publication_date, INSERTED.createdAt, INSERTED.updatedAt, INSERTED.isDelete, INSERTED.quantity, INSERTED.discount, INSERTED.purchase_price";
const effectivePriceSql = `CASE
    WHEN sale.discount_percent IS NOT NULL THEN ROUND(b.price * (100.0 - sale.discount_percent) / 100.0, 0)
    ELSE ROUND(b.price * (100.0 - b.discount) / 100.0, 0)
END`;
const activeSaleApplySql = `OUTER APPLY (
    SELECT TOP 1 fs.discount_percent
    FROM dbo.flash_sale_books fsb
    INNER JOIN dbo.flash_sales fs ON fs.id = fsb.flash_sale_id
    WHERE fsb.book_id = b.id AND fs.is_deleted = 0
      AND fs.starts_at <= SYSUTCDATETIME() AND SYSUTCDATETIME() < fs.ends_at
    ORDER BY fs.starts_at DESC, fs.id DESC
) sale`;

async function syncBookCategories(transaction, bookId, categoryIds) {
    if (!Array.isArray(categoryIds)) {
        const error = new Error("categoryIds phải là một danh sách mảng.");
        error.statusCode = 400;
        throw error;
    }

    for (const cid of categoryIds) {
        if (typeof cid !== "number" || !Number.isInteger(cid) || cid <= 0) {
            const error = new Error("Mỗi ID thể loại phải là một số nguyên dương hợp lệ.");
            error.statusCode = 400;
            throw error;
        }
    }

    const cleanIds = [...new Set(categoryIds)];

    if (cleanIds.length > 0) {
        const checkReq = new sql.Request(transaction);
        const catResult = await checkReq.query(`SELECT id FROM dbo.categories WHERE id IN (${cleanIds.join(",")}) AND isDelete = 0`);
        const existingIds = new Set(catResult.recordset.map((r) => r.id));

        for (const cid of cleanIds) {
            if (!existingIds.has(cid)) {
                const error = new Error(`Thể loại với ID ${cid} không tồn tại hoặc đã bị ẩn.`);
                error.statusCode = 400;
                throw error;
            }
        }
    }

    const delReq = new sql.Request(transaction);
    delReq.input("book_id", sql.Int, bookId);
    await delReq.query("DELETE FROM dbo.book_categories WHERE book_id = @book_id");

    for (const cid of cleanIds) {
        const insReq = new sql.Request(transaction);
        insReq.input("book_id", sql.Int, bookId);
        insReq.input("category_id", sql.Int, cid);
        await insReq.query("INSERT INTO dbo.book_categories (book_id, category_id) VALUES (@book_id, @category_id)");
    }
}

async function create({
    title,
    author,
    isbn,
    publisher = null,
    publication_year = null,
    edition = null,
    price,
    description = null,
    image = null,
    publication_date = null,
    quantity = 0,
    discount = 0,
    purchase_price = 0,
    categoryIds = [],
    defaultBranchId = null,
}) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    let isTransactionActive = false;

    try {
        await transaction.begin();
        isTransactionActive = true;

        const bookReq = new sql.Request(transaction);
        const result = await bookReq
            .input("title", sql.NVarChar(255), title)
            .input("author", sql.NVarChar(255), author)
            .input("isbn", sql.VarChar(13), isbn)
            .input("publisher", sql.NVarChar(255), publisher)
            .input("publication_year", sql.SmallInt, publication_year)
            .input("edition", sql.NVarChar(100), edition)
            .input("price", sql.Int, price)
            .input("description", sql.NVarChar(sql.MAX), description)
            .input("image", sql.VarChar(255), image)
            .input("publication_date", sql.DateTime, publication_date)
            .input("quantity", sql.Int, quantity)
            .input("discount", sql.Int, discount)
            .input("purchase_price", sql.Int, purchase_price)
            .query(`INSERT INTO dbo.books 
                    (title, author, isbn, publisher, publication_year, edition, price, description, image, publication_date, quantity, discount, purchase_price) 
                    OUTPUT ${insertedBookColumns} 
                    VALUES (@title, @author, @isbn, @publisher, @publication_year, @edition, @price, @description, @image, @publication_date, @quantity, @discount, @purchase_price)`);

        const createdBook = result.recordset[0];

        if (categoryIds !== null && categoryIds !== undefined) {
            await syncBookCategories(transaction, createdBook.id, categoryIds);
        }

        await branchInventoryModel.seedBookAcrossBranches(transaction, createdBook.id, {
            defaultBranchId,
            initialQuantity: quantity,
        });

        await transaction.commit();
        isTransactionActive = false;
        return createdBook;
    } catch (error) {
        if (isTransactionActive) {
            await transaction.rollback().catch(() => null);
        }
        throw error;
    }
}

async function attachActiveFlashSales(books) {
    if (!books.length) return books;
    const pool = await connectDB();
    const ids = books.map((book) => Number(book.id)).filter(Number.isInteger);
    const request = pool.request();
    const parameters = ids.map((id, index) => {
        request.input(`flashBookId${index}`, sql.Int, id);
        return `@flashBookId${index}`;
    });
    const result = await request.query(`
        SELECT fsb.book_id, fs.id AS flash_sale_id, fs.name AS flash_sale_name,
               fs.discount_percent AS flash_sale_discount,
               CONVERT(VARCHAR(33), fs.starts_at, 126) + 'Z' AS flash_sale_starts_at,
               CONVERT(VARCHAR(33), fs.ends_at, 126) + 'Z' AS flash_sale_ends_at,
               fs.is_deleted AS flash_sale_is_deleted
        FROM dbo.flash_sale_books fsb
        INNER JOIN dbo.flash_sales fs ON fs.id = fsb.flash_sale_id
        WHERE fsb.book_id IN (${parameters.join(", ")})
          AND fs.is_deleted = 0
          AND SYSUTCDATETIME() < fs.ends_at
        ORDER BY CASE WHEN fs.starts_at <= SYSUTCDATETIME() THEN 0 ELSE 1 END,
                 fs.starts_at DESC, fs.id DESC
    `);
    const salesByBookId = new Map(result.recordset.map((sale) => [Number(sale.book_id), sale]));
    return books.map((book) => ({ ...book, ...(salesByBookId.get(Number(book.id)) || {}) }));
}

async function findByIdWithColumns(id, columns, { includeDeleted = false } = {}) {
    const pool = await connectDB();
    const condition = includeDeleted ? "WHERE id = @id" : "WHERE id = @id AND isDelete = 0";
    const result = await pool.request()
        .input("id", sql.Int, id)
        .query(`SELECT TOP 1 ${columns} FROM dbo.books ${condition}`);

    const book = result.recordset[0];
    if (!book) return null;
    const [bookWithSale] = await attachActiveFlashSales([book]);

    const catResult = await pool.request()
        .input("book_id", sql.Int, id)
        .query(`SELECT c.id, c.name, c.description, c.image 
                FROM dbo.categories c 
                INNER JOIN dbo.book_categories bc ON c.id = bc.category_id 
                WHERE bc.book_id = @book_id AND c.isDelete = 0`);
    bookWithSale.categories = catResult.recordset;
    return bookWithSale;
}

async function findById(id, options = {}) {
    return await findByIdWithColumns(id, bookColumns, options);
}

async function findByIdClient(id) {
    return await findByIdWithColumns(id, publicBookColumns);
}

async function findAllWithColumns(columns, {
    page = 1,
    limit = 10,
    search = "",
    categoryId = null,
    minPrice = null,
    maxPrice = null,
    sort = "newest",
    includeDeleted = false,
    isDelete = null,
} = {}) {
    const pool = await connectDB();
    const request = pool.request();
    const conditions = [];

    if (!includeDeleted) {
        conditions.push("b.isDelete = 0");
    } else if (isDelete !== null && isDelete !== undefined) {
        request.input("isDelete", sql.Int, Number(isDelete));
        conditions.push("b.isDelete = @isDelete");
    }

    if (search && search.trim()) {
        request.input("search", sql.NVarChar(255), `%${search.trim()}%`);
        conditions.push("(b.title LIKE @search OR b.author LIKE @search OR b.isbn LIKE @search OR b.publisher LIKE @search)");
    }

    if (categoryId) {
        request.input("categoryId", sql.Int, Number(categoryId));
        conditions.push("b.id IN (SELECT bc.book_id FROM dbo.book_categories bc INNER JOIN dbo.categories c ON bc.category_id = c.id WHERE bc.category_id = @categoryId AND c.isDelete = 0)");
    }

    if (minPrice !== null && minPrice !== undefined) {
        request.input("minPrice", sql.Int, Number(minPrice));
        conditions.push(`${effectivePriceSql} >= @minPrice`);
    }

    if (maxPrice !== null && maxPrice !== undefined) {
        request.input("maxPrice", sql.Int, Number(maxPrice));
        conditions.push(`${effectivePriceSql} <= @maxPrice`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    let orderBy = "b.id DESC";
    if (sort === "price_asc") {
        orderBy = `${effectivePriceSql} ASC, b.id DESC`;
    } else if (sort === "price_desc") {
        orderBy = `${effectivePriceSql} DESC, b.id DESC`;
    } else if (sort === "discount") {
        orderBy = `CASE WHEN sale.discount_percent IS NOT NULL THEN sale.discount_percent ELSE b.discount END DESC, b.id DESC`;
    } else if (sort === "oldest") {
        orderBy = "b.publication_date ASC, b.id ASC";
    } else if (sort === "newest") {
        orderBy = "b.publication_date DESC, b.id DESC";
    }

    const countQuery = `SELECT COUNT(DISTINCT b.id) AS total FROM dbo.books b ${activeSaleApplySql} ${whereClause}`;
    const countResult = await request.query(countQuery);
    const total = countResult.recordset[0]?.total || 0;

    const offset = (page - 1) * limit;

    request.input("offset", sql.BigInt, offset);
    request.input("limit", sql.Int, limit);

    const dataQuery = `SELECT ${columns.split(", ").map((col) => `b.${col}`).join(", ")}
                       FROM dbo.books b
                       ${activeSaleApplySql}
                       ${whereClause}
                       ORDER BY ${orderBy}
                       OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;

    const dataResult = await request.query(dataQuery);
    const books = await attachActiveFlashSales(dataResult.recordset);

    if (books.length > 0) {
        const bookIds = books.map((b) => b.id);
        const catReq = pool.request();
        const catCondition = includeDeleted ? "" : "AND c.isDelete = 0";
        const catResult = await catReq.query(`SELECT bc.book_id, c.id, c.name, c.description, c.image
                                              FROM dbo.categories c
                                              INNER JOIN dbo.book_categories bc ON c.id = bc.category_id
                                              WHERE bc.book_id IN (${bookIds.join(",")}) ${catCondition}`);
        const catMap = {};
        for (const row of catResult.recordset) {
            if (!catMap[row.book_id]) {
                catMap[row.book_id] = [];
            }
            catMap[row.book_id].push({
                id: row.id,
                name: row.name,
                description: row.description,
                image: row.image,
            });
        }
        for (const b of books) {
            b.categories = catMap[b.id] || [];
        }
    }

    const priceRangeResult = await pool.request().query(
        `SELECT ISNULL(MIN(${effectivePriceSql}), 0) AS minPrice,
                ISNULL(MAX(${effectivePriceSql}), 0) AS maxPrice
         FROM dbo.books b
         ${activeSaleApplySql}
         ${includeDeleted ? "" : "WHERE b.isDelete = 0"}`
    );
    const rawMaxPrice = Number(priceRangeResult.recordset[0]?.maxPrice) || 0;
    const roundedMaxPrice = rawMaxPrice > 0
        ? Math.min(MAX_INT32, Math.ceil(rawMaxPrice / 10000) * 10000)
        : 500000;

    return {
        ...buildPage(books, total, page, limit, { rowsKey: "books", minTotalPages: 1 }),
        priceRange: {
            min: 0,
            max: roundedMaxPrice,
        },
    };
}

async function findAll(options = {}) {
    return await findAllWithColumns(bookColumns, options);
}

async function findAllClient(options = {}) {
    return await findAllWithColumns(publicBookColumns, options);
}

async function update(id, fields = {}, categoryIds = null) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    let isTransactionActive = false;

    try {
        await transaction.begin();
        isTransactionActive = true;

        if (fields.quantity !== undefined) {
            await branchInventoryModel.lockBooksForStockUpdate(transaction, [id]);
        }
        const stockBranchId = fields.quantity !== undefined
            ? await branchInventoryModel.lockBranchForStockUpdate(transaction, fields.branchId || null)
            : null;

        const bookReq = new sql.Request(transaction);
        bookReq.input("id", sql.Int, id);

        const setClauses = [];

        if (fields.title !== undefined) {
            bookReq.input("title", sql.NVarChar(255), fields.title);
            setClauses.push("title = @title");
        }
        if (fields.author !== undefined) {
            bookReq.input("author", sql.NVarChar(255), fields.author);
            setClauses.push("author = @author");
        }
        if (fields.isbn !== undefined) {
            bookReq.input("isbn", sql.VarChar(13), fields.isbn);
            setClauses.push("isbn = @isbn");
        }
        if (fields.publisher !== undefined) {
            bookReq.input("publisher", sql.NVarChar(255), fields.publisher);
            setClauses.push("publisher = @publisher");
        }
        if (fields.publication_year !== undefined) {
            bookReq.input("publication_year", sql.SmallInt, fields.publication_year);
            setClauses.push("publication_year = @publication_year");
        }
        if (fields.edition !== undefined) {
            bookReq.input("edition", sql.NVarChar(100), fields.edition);
            setClauses.push("edition = @edition");
        }
        if (fields.price !== undefined) {
            bookReq.input("price", sql.Int, fields.price);
            setClauses.push("price = @price");
        }
        if (fields.description !== undefined) {
            bookReq.input("description", sql.NVarChar(sql.MAX), fields.description);
            setClauses.push("description = @description");
        }
        if (fields.image !== undefined) {
            bookReq.input("image", sql.VarChar(255), fields.image);
            setClauses.push("image = @image");
        }
        if (fields.publication_date !== undefined) {
            bookReq.input("publication_date", sql.DateTime, fields.publication_date);
            setClauses.push("publication_date = @publication_date");
        }
        if (fields.quantity !== undefined) {
            bookReq.input("quantity", sql.Int, fields.quantity);
            setClauses.push("quantity = @quantity");
        }
        if (fields.discount !== undefined) {
            bookReq.input("discount", sql.Int, fields.discount);
            setClauses.push("discount = @discount");
        }
        if (fields.purchase_price !== undefined) {
            bookReq.input("purchase_price", sql.Int, fields.purchase_price);
            setClauses.push("purchase_price = @purchase_price");
        }

        let updatedBook = null;

        if (setClauses.length > 0) {
            setClauses.push("updatedAt = GETDATE()");
            const updateQuery = `UPDATE dbo.books 
                                 SET ${setClauses.join(", ")} 
                                 OUTPUT ${insertedBookColumns} 
                                 WHERE id = @id AND isDelete = 0`;
            const result = await bookReq.query(updateQuery);
            updatedBook = result.recordset[0];
            if (!updatedBook) {
                await transaction.rollback();
                isTransactionActive = false;
                return null;
            }
        } else {
            const checkReq = new sql.Request(transaction);
            checkReq.input("id", sql.Int, id);
            const checkResult = await checkReq.query(`SELECT TOP 1 ${bookColumns} FROM dbo.books WHERE id = @id AND isDelete = 0`);
            updatedBook = checkResult.recordset[0];
            if (!updatedBook) {
                await transaction.rollback();
                isTransactionActive = false;
                return null;
            }
        }

        if (categoryIds !== null && categoryIds !== undefined) {
            await syncBookCategories(transaction, id, categoryIds);
        }

        if (fields.quantity !== undefined) {
            const syncedTotal = await branchInventoryModel.setDefaultBranchStockInTransaction(
                transaction,
                id,
                fields.quantity,
                stockBranchId
            );
            if (syncedTotal !== null && syncedTotal !== undefined) {
                updatedBook.quantity = syncedTotal;
            }
        }

        await transaction.commit();
        isTransactionActive = false;
        return updatedBook;
    } catch (error) {
        if (isTransactionActive) {
            await transaction.rollback().catch(() => null);
        }
        throw error;
    }
}

async function softDelete(id, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const result = await new sql.Request(executor)
        .input("id", sql.Int, id)
        .query(`UPDATE dbo.books 
                SET isDelete = 1, updatedAt = GETDATE() 
                OUTPUT ${insertedBookColumns} 
                WHERE id = @id AND isDelete = 0`);
    return result.recordset[0] || null;
}

async function restore(id, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const result = await new sql.Request(executor)
        .input("id", sql.Int, id)
        .query(`UPDATE dbo.books 
                SET isDelete = 0, updatedAt = GETDATE() 
                OUTPUT ${insertedBookColumns} 
                WHERE id = @id AND isDelete = 1`);
    return result.recordset[0] || null;
}

async function setCategories(bookId, categoryIds = []) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    let isTransactionActive = false;

    try {
        await transaction.begin();
        isTransactionActive = true;

        const checkReq = new sql.Request(transaction);
        checkReq.input("id", sql.Int, bookId);
        const checkResult = await checkReq.query("SELECT TOP 1 id FROM dbo.books WHERE id = @id AND isDelete = 0");
        if (!checkResult.recordset[0]) {
            await transaction.rollback();
            isTransactionActive = false;
            return false;
        }

        await syncBookCategories(transaction, bookId, categoryIds);
        await transaction.commit();
        isTransactionActive = false;
        return true;
    } catch (error) {
        if (isTransactionActive) {
            await transaction.rollback().catch(() => null);
        }
        throw error;
    }
}

async function findRelatedBooks(bookId, categoryIds = [], limit = 4) {
    if (!Array.isArray(categoryIds) || categoryIds.length === 0) return [];
    const validIds = categoryIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
    if (validIds.length === 0) return [];

    const safeLimit = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 20) : 4;
    const pool = await connectDB();
    const request = pool.request();
    request.input("bookId", sql.Int, Number(bookId));
    request.input("limit", sql.Int, safeLimit);

    const cols = publicBookColumns.split(", ").map((col) => `b.${col}`).join(", ");
    const query = `SELECT TOP (@limit) ${cols} 
                   FROM dbo.books b 
                   WHERE b.id != @bookId 
                     AND b.isDelete = 0 
                     AND b.id IN (
                         SELECT bc.book_id 
                         FROM dbo.book_categories bc 
                         INNER JOIN dbo.categories c ON bc.category_id = c.id 
                         WHERE bc.category_id IN (${validIds.join(",")}) 
                           AND c.isDelete = 0
                     ) 
                   ORDER BY b.id DESC`;
    const result = await request.query(query);
    return result.recordset;
}

async function findByIsbn(isbn, { includeDeleted = false } = {}) {
    const pool = await connectDB();
    const condition = includeDeleted ? "" : " AND isDelete = 0";
    const result = await pool.request()
        .input("isbn", sql.VarChar(13), isbn)
        .query(`SELECT TOP 1 ${bookColumns} FROM dbo.books WHERE isbn = @isbn${condition} ORDER BY isDelete ASC, id DESC`);
    return result.recordset[0] || null;
}

async function deductStock(bookId, quantity, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const req = new sql.Request(executor);
    const result = await req
        .input("id", sql.Int, Number(bookId))
        .input("quantity", sql.Int, Number(quantity))
        .query(`UPDATE dbo.books 
                SET quantity = quantity - @quantity, updatedAt = GETDATE() 
                OUTPUT ${insertedBookColumns} 
                WHERE id = @id AND isDelete = 0 AND quantity >= @quantity`);

    const updated = result.recordset[0];
    if (!updated) {
        const checkReq = new sql.Request(executor);
        checkReq.input("id", sql.Int, Number(bookId));
        const checkResult = await checkReq.query("SELECT id, title, quantity, isDelete FROM dbo.books WHERE id = @id");
        const book = checkResult.recordset[0];
        if (!book || book.isDelete === 1) {
            throw new AppError("Sách không tồn tại hoặc đã ngừng kinh doanh.", 404);
        }
        throw new AppError(`Ấn phẩm "${book.title}" không đủ số lượng tồn kho (chỉ còn ${book.quantity} cuốn).`, 409);
    }
    return updated;
}

async function restoreStock(bookId, quantity, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const req = new sql.Request(executor);
    const result = await req
        .input("id", sql.Int, Number(bookId))
        .input("quantity", sql.Int, Math.max(0, Number(quantity) || 0))
        .query(`UPDATE dbo.books 
                SET quantity = quantity + @quantity, updatedAt = GETDATE() 
                OUTPUT ${insertedBookColumns} 
                WHERE id = @id AND isDelete = 0`);
    return result.recordset[0] || null;
}

module.exports = {
    create,
    findById,
    findByIdClient,
    findByIsbn,
    findAll,
    findAllClient,
    update,
    softDelete,
    restore,
    setCategories,
    findRelatedBooks,
    deductStock,
    restoreStock,
};
