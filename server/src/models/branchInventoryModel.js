const { sql, connectDB } = require("../config/connectDB");
const branchModel = require("./branchModel");
const AppError = require("../utils/AppError");

async function getStockByBranch(branchId, bookId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("branch_id", sql.Int, branchId)
        .input("book_id", sql.Int, bookId)
        .query(`
            SELECT TOP 1 branch_id, book_id, quantity, updatedAt
            FROM dbo.branch_inventory
            WHERE branch_id = @branch_id AND book_id = @book_id
        `);
    return result.recordset[0] || null;
}

async function getStockByBranchMap(branchId, bookIds = []) {
    if (!branchId || !Array.isArray(bookIds) || bookIds.length === 0) {
        return new Map();
    }
    const cleanIds = [...new Set(bookIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (cleanIds.length === 0) {
        return new Map();
    }
    const pool = await connectDB();
    const result = await pool.request()
        .input("branch_id", sql.Int, branchId)
        .query(`
            SELECT book_id, quantity
            FROM dbo.branch_inventory
            WHERE branch_id = @branch_id
              AND book_id IN (${cleanIds.join(",")})
        `);
    const map = new Map();
    for (const row of result.recordset) {
        map.set(Number(row.book_id), Number(row.quantity));
    }
    return map;
}

// Aggregate quantity sync reads every branch row, so lock books before branch inventory rows.
async function lockBooksForStockUpdate(transaction, bookIds = []) {
    const cleanIds = [...new Set(bookIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    for (const bookId of cleanIds) {
        await new sql.Request(transaction)
            .input("book_id", sql.Int, bookId)
            .query("SELECT id FROM dbo.books WITH (UPDLOCK, HOLDLOCK) WHERE id = @book_id");
    }
}

async function lockAllBooksForStockUpdate(transaction) {
    await new sql.Request(transaction)
        .query("SELECT id FROM dbo.books WITH (UPDLOCK) ORDER BY id ASC");
}

async function deductStock(transaction, branchId, bookId, quantity) {
    await lockBooksForStockUpdate(transaction, [bookId]);
    const result = await new sql.Request(transaction)
        .input("branch_id", sql.Int, branchId)
        .input("book_id", sql.Int, bookId)
        .input("quantity", sql.Int, quantity)
        .query(`
            UPDATE dbo.branch_inventory
            SET quantity = quantity - @quantity,
                updatedAt = SYSUTCDATETIME()
            OUTPUT INSERTED.quantity
            WHERE branch_id = @branch_id
              AND book_id = @book_id
              AND quantity >= @quantity
        `);

    if (!result.recordset[0]) {
        throw new AppError("Tồn kho tại chi nhánh vừa thay đổi. Vui lòng kiểm tra lại số lượng và thử lại.", 409);
    }

    await syncBookTotalQuantity(transaction, bookId);
    return Number(result.recordset[0].quantity);
}

async function lockBranchForStockRestore(transaction, branchId) {
    const result = await new sql.Request(transaction)
        .input("branch_id", sql.Int, branchId)
        .query("SELECT id FROM dbo.branches WITH (UPDLOCK, HOLDLOCK) WHERE id = @branch_id");
    if (!result.recordset[0]) {
        throw new AppError("Không tìm thấy chi nhánh gốc của đơn hàng để hoàn tồn kho.", 404);
    }
}

async function restoreStock(transaction, branchId, bookId, quantity) {
    await lockBooksForStockUpdate(transaction, [bookId]);
    await lockBranchForStockRestore(transaction, branchId);

    const inventoryResult = await new sql.Request(transaction)
        .input("branch_id", sql.Int, branchId)
        .input("book_id", sql.Int, bookId)
        .query(`SELECT quantity FROM dbo.branch_inventory WITH (UPDLOCK, HOLDLOCK)
                WHERE branch_id = @branch_id AND book_id = @book_id`);

    if (inventoryResult.recordset[0]) {
        await new sql.Request(transaction)
            .input("branch_id", sql.Int, branchId)
            .input("book_id", sql.Int, bookId)
            .input("quantity", sql.Int, quantity)
            .query(`UPDATE dbo.branch_inventory
                    SET quantity = quantity + @quantity,
                        updatedAt = SYSUTCDATETIME()
                    WHERE branch_id = @branch_id AND book_id = @book_id`);
    } else {
        await new sql.Request(transaction)
            .input("branch_id", sql.Int, branchId)
            .input("book_id", sql.Int, bookId)
            .input("quantity", sql.Int, quantity)
            .query(`INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
                    VALUES (@branch_id, @book_id, @quantity)`);
    }

    await syncBookTotalQuantity(transaction, bookId);
}

async function getStockSummaryByBook(bookId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("book_id", sql.Int, bookId)
        .query(`
            SELECT
                br.id AS branch_id,
                br.code AS branch_code,
                br.name AS branch_name,
                br.address AS branch_address,
                br.district_name,
                br.is_default,
                ISNULL(bi.quantity, 0) AS quantity
            FROM dbo.branches br
            LEFT JOIN dbo.branch_inventory bi
                ON bi.branch_id = br.id AND bi.book_id = @book_id
            WHERE br.isDelete = 0 AND br.is_active = 1
            ORDER BY br.is_default DESC, br.id ASC
        `);
    return result.recordset;
}

async function findInventoryByBranch(branchId, { search = "", page = 1, limit = 20, lowStockOnly = false } = {}) {
    const pool = await connectDB();
    const request = pool.request()
        .input("branch_id", sql.Int, branchId)
        .input("offset", sql.Int, (page - 1) * limit)
        .input("limit", sql.Int, limit);

    const conditions = ["b.isDelete = 0"];
    const trimmedSearch = typeof search === "string" ? search.trim() : "";
    if (trimmedSearch) {
        request.input("search", sql.NVarChar(255), `%${trimmedSearch}%`);
        conditions.push("(b.title LIKE @search OR b.author LIKE @search OR b.isbn LIKE @search)");
    }
    if (lowStockOnly) {
        conditions.push("ISNULL(bi.quantity, 0) <= 5");
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const countResult = await request.query(`
        SELECT COUNT(*) AS total
        FROM dbo.books b
        LEFT JOIN dbo.branch_inventory bi
            ON bi.book_id = b.id AND bi.branch_id = @branch_id
        ${whereClause}
    `);
    const total = Number(countResult.recordset[0]?.total || 0);

    const dataResult = await request.query(`
        SELECT
            b.id AS book_id,
            b.title,
            b.author,
            b.isbn,
            b.price,
            b.discount,
            b.image,
            b.quantity AS total_quantity,
            ISNULL(bi.quantity, 0) AS quantity,
            bi.updatedAt
        FROM dbo.books b
        LEFT JOIN dbo.branch_inventory bi
            ON bi.book_id = b.id AND bi.branch_id = @branch_id
        ${whereClause}
        ORDER BY COALESCE(bi.updatedAt, b.createdAt) DESC, b.id DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return {
        items: dataResult.recordset,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1
    };
}

async function syncBookTotalQuantity(transaction, bookId) {
    const result = await new sql.Request(transaction)
        .input("book_id", sql.Int, bookId)
        .query(`
            UPDATE dbo.books
            SET quantity = (
                SELECT ISNULL(SUM(bi.quantity), 0)
                FROM dbo.branch_inventory bi
                INNER JOIN dbo.branches br ON br.id = bi.branch_id
                WHERE bi.book_id = @book_id
                  AND br.isDelete = 0
                  AND br.is_active = 1
            ),
            updatedAt = GETDATE()
            OUTPUT INSERTED.quantity
            WHERE id = @book_id
        `);
    return Number(result.recordset[0]?.quantity || 0);
}

async function syncBooksTotalQuantityForBranch(branchId, transaction = null) {
    const executor = transaction || await connectDB();
    await new sql.Request(executor)
        .input("branch_id", sql.Int, branchId)
        .query(`
            UPDATE b
            SET b.quantity = ISNULL((
                SELECT SUM(bi.quantity)
                FROM dbo.branch_inventory bi
                INNER JOIN dbo.branches br ON br.id = bi.branch_id
                WHERE bi.book_id = b.id
                  AND br.isDelete = 0
                  AND br.is_active = 1
            ), 0),
            b.updatedAt = GETDATE()
            FROM dbo.books b
            WHERE EXISTS (
                SELECT 1
                FROM dbo.branch_inventory bi2
                WHERE bi2.book_id = b.id AND bi2.branch_id = @branch_id
            )
        `);
}

async function lockBranchForStockUpdate(transaction, branchId = null) {
    let targetBranchId = branchId;
    if (!targetBranchId) {
        const defaultBranchResult = await new sql.Request(transaction).query(`
            SELECT TOP 1 id
            FROM dbo.branches WITH (UPDLOCK, HOLDLOCK)
            WHERE is_default = 1 AND isDelete = 0
            ORDER BY id ASC
        `);
        targetBranchId = defaultBranchResult.recordset[0]?.id || null;
    }
    if (!targetBranchId) return null;

    const branch = await branchModel.findByIdForUpdate(targetBranchId, transaction);
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh để cập nhật tồn kho.", 404);
    }
    return Number(targetBranchId);
}

async function setDefaultBranchStockInTransaction(transaction, bookId, quantity, targetBranchId = null) {
    if (!targetBranchId) return null;

    const branch = await branchModel.findByIdForUpdate(targetBranchId, transaction);
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh để cập nhật tồn kho.", 404);
    }

    const updateResult = await new sql.Request(transaction)
        .input("branch_id", sql.Int, targetBranchId)
        .input("book_id", sql.Int, bookId)
        .input("quantity", sql.Int, quantity)
        .query(`
            UPDATE dbo.branch_inventory
            SET quantity = @quantity,
                updatedAt = SYSUTCDATETIME()
            WHERE branch_id = @branch_id AND book_id = @book_id
        `);

    if (updateResult.rowsAffected[0] === 0) {
        await new sql.Request(transaction)
            .input("branch_id", sql.Int, targetBranchId)
            .input("book_id", sql.Int, bookId)
            .input("quantity", sql.Int, quantity)
            .query(`
                INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
                VALUES (@branch_id, @book_id, @quantity)
            `);
    }

    return syncBookTotalQuantity(transaction, bookId);
}

async function setStock(branchId, bookId, quantity) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        await lockBooksForStockUpdate(transaction, [bookId]);
        const branch = await branchModel.findByIdForUpdate(branchId, transaction);
        if (!branch) {
            throw new AppError("Không tìm thấy chi nhánh để cập nhật tồn kho.", 404);
        }

        const updateResult = await new sql.Request(transaction)
            .input("branch_id", sql.Int, branchId)
            .input("book_id", sql.Int, bookId)
            .input("quantity", sql.Int, quantity)
            .query(`
                UPDATE dbo.branch_inventory
                SET quantity = @quantity,
                    updatedAt = SYSUTCDATETIME()
                WHERE branch_id = @branch_id AND book_id = @book_id
            `);

        if (updateResult.rowsAffected[0] === 0) {
            await new sql.Request(transaction)
                .input("branch_id", sql.Int, branchId)
                .input("book_id", sql.Int, bookId)
                .input("quantity", sql.Int, quantity)
                .query(`
                    INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
                    VALUES (@branch_id, @book_id, @quantity)
                `);
        }

        const totalQuantity = await syncBookTotalQuantity(transaction, bookId);
        await transaction.commit();
        return {
            branch_id: branchId,
            book_id: bookId,
            quantity,
            total_quantity: totalQuantity
        };
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void 0;
        }
        throw error;
    }
}

async function seedBookAcrossBranches(transaction, bookId, { defaultBranchId = null, initialQuantity = 0 } = {}) {
    await new sql.Request(transaction).query(`
        SELECT id
        FROM dbo.branches WITH (UPDLOCK, HOLDLOCK)
        WHERE isDelete = 0
        ORDER BY id ASC
    `);

    await new sql.Request(transaction)
        .input("book_id", sql.Int, bookId)
        .input("default_branch_id", sql.Int, defaultBranchId)
        .input("initial_quantity", sql.Int, initialQuantity)
        .query(`
            INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
            SELECT
                br.id,
                @book_id,
                CASE
                    WHEN (@default_branch_id IS NOT NULL AND br.id = @default_branch_id)
                        OR (@default_branch_id IS NULL AND br.is_default = 1)
                    THEN @initial_quantity
                    ELSE 0
                END
            FROM dbo.branches AS br WITH (UPDLOCK, HOLDLOCK)
            WHERE br.isDelete = 0
              AND NOT EXISTS (
                  SELECT 1
                  FROM dbo.branch_inventory bi
                  WHERE bi.branch_id = br.id AND bi.book_id = @book_id
              )
        `);
}

module.exports = {
    getStockByBranch,
    getStockByBranchMap,
    lockBooksForStockUpdate,
    lockAllBooksForStockUpdate,
    lockBranchForStockRestore,
    deductStock,
    restoreStock,
    getStockSummaryByBook,
    findInventoryByBranch,
    syncBookTotalQuantity,
    syncBooksTotalQuantityForBranch,
    setDefaultBranchStockInTransaction,
    lockBranchForStockUpdate,
    setStock,
    seedBookAcrossBranches
};
