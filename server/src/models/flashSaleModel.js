const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");

async function findAll() {
    const pool = await connectDB();
    const result = await pool.request().query(`
        SELECT fs.id, fs.name, fs.discount_percent, fs.starts_at, fs.ends_at, fs.is_deleted, fs.created_at,
               COUNT(fsb.book_id) AS book_count,
               STRING_AGG(CONVERT(VARCHAR(12), fsb.book_id), ',') AS book_ids,
               STRING_AGG(b.title, N', ') AS book_titles
        FROM dbo.flash_sales fs
        LEFT JOIN dbo.flash_sale_books fsb ON fsb.flash_sale_id = fs.id
        LEFT JOIN dbo.books b ON b.id = fsb.book_id
        GROUP BY fs.id, fs.name, fs.discount_percent, fs.starts_at, fs.ends_at, fs.is_deleted, fs.created_at
        ORDER BY fs.created_at DESC, fs.id DESC
    `);
    return result.recordset.map((sale) => ({
        ...sale,
        book_count: Number(sale.book_count),
        book_ids: sale.book_ids ? sale.book_ids.split(",").map(Number) : [],
    }));
}

async function create({ name, discountPercent, startsAt, endsAt, bookIds }) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const locks = new sql.Request(transaction);
        await locks.query(`
            DECLARE @lockResult INT;
            EXEC @lockResult = sp_getapplock
                @Resource = 'flash-sale-overlap-check',
                @LockMode = 'Exclusive',
                @LockOwner = 'Transaction',
                @LockTimeout = 10000;
            IF @lockResult < 0 THROW 51000, 'Không thể khóa kiểm tra lịch Flash Sale.', 1;
        `);
        locks.input("starts_at", sql.DateTime2, startsAt).input("ends_at", sql.DateTime2, endsAt);
        const ids = bookIds.map((id, index) => {
            locks.input(`bookId${index}`, sql.Int, id);
            return `@bookId${index}`;
        });
        const overlap = await locks.query(`
            SELECT TOP 1 fs.id, fs.name
            FROM dbo.flash_sales fs WITH (UPDLOCK, HOLDLOCK)
            INNER JOIN dbo.flash_sale_books fsb ON fsb.flash_sale_id = fs.id
            WHERE fs.is_deleted = 0
              AND fsb.book_id IN (${ids.join(", ")})
              AND fs.starts_at < @ends_at
              AND fs.ends_at > @starts_at
        `);
        if (overlap.recordset.length) {
            throw new AppError(
                `Sách đã nằm trong chiến dịch “${overlap.recordset[0].name}” ở khoảng thời gian này.`,
                409,
                undefined,
                { code: "FLASH_SALE_OVERLAP" }
            );
        }
        const request = new sql.Request(transaction);
        request.input("name", sql.NVarChar(120), name)
            .input("discount_percent", sql.TinyInt, discountPercent)
            .input("starts_at", sql.DateTime2, startsAt)
            .input("ends_at", sql.DateTime2, endsAt);
        const result = await request.query(`
            INSERT INTO dbo.flash_sales (name, discount_percent, starts_at, ends_at)
            OUTPUT INSERTED.id, INSERTED.name, INSERTED.discount_percent, INSERTED.starts_at, INSERTED.ends_at, INSERTED.is_deleted, INSERTED.created_at
            VALUES (@name, @discount_percent, @starts_at, @ends_at);
        `);
        const sale = result.recordset[0];
        for (const bookId of bookIds) {
            const insert = new sql.Request(transaction);
            insert.input("sale_id", sql.Int, sale.id).input("book_id", sql.Int, bookId);
            await insert.query("INSERT INTO dbo.flash_sale_books (flash_sale_id, book_id) VALUES (@sale_id, @book_id)");
        }
        await transaction.commit();
        return { ...sale, book_ids: bookIds, book_count: bookIds.length };
    } catch (error) {
        await transaction.rollback().catch(() => null);
        throw error;
    }
}

async function changeStatus(id, isDeleted) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const lockRequest = new sql.Request(transaction);
        await lockRequest.query(`
            DECLARE @lockResult INT;
            EXEC @lockResult = sp_getapplock
                @Resource = 'flash-sale-overlap-check',
                @LockMode = 'Exclusive',
                @LockOwner = 'Transaction',
                @LockTimeout = 10000;
            IF @lockResult < 0 THROW 51000, 'Không thể khóa kiểm tra lịch Flash Sale.', 1;
        `);
        const request = new sql.Request(transaction)
            .input("id", sql.Int, id)
            .input("is_deleted", sql.Bit, isDeleted);
        if (!isDeleted) {
            const overlap = await request.query(`
                SELECT TOP 1 target.id, target.name, existing.name AS overlapping_name
                FROM dbo.flash_sales target WITH (UPDLOCK, HOLDLOCK)
                INNER JOIN dbo.flash_sale_books target_book ON target_book.flash_sale_id = target.id
                INNER JOIN dbo.flash_sale_books existing_book ON existing_book.book_id = target_book.book_id
                INNER JOIN dbo.flash_sales existing WITH (UPDLOCK, HOLDLOCK) ON existing.id = existing_book.flash_sale_id
                WHERE target.id = @id
                  AND target.is_deleted = 1
                  AND existing.is_deleted = 0
                  AND existing.id <> target.id
                  AND existing.starts_at < target.ends_at
                  AND existing.ends_at > target.starts_at
            `);
            if (overlap.recordset.length) {
                throw new AppError(
                    `Không thể khôi phục vì sách đang nằm trong chiến dịch “${overlap.recordset[0].overlapping_name}” ở khoảng thời gian này.`,
                    409,
                    undefined,
                    { code: "FLASH_SALE_OVERLAP" }
                );
            }
        }
        const result = await new sql.Request(transaction)
            .input("id", sql.Int, id)
            .input("is_deleted", sql.Bit, isDeleted)
            .query(`UPDATE dbo.flash_sales SET is_deleted = @is_deleted
                    OUTPUT INSERTED.id, INSERTED.name, INSERTED.discount_percent, INSERTED.starts_at, INSERTED.ends_at, INSERTED.is_deleted, INSERTED.created_at
                    WHERE id = @id`);
        await transaction.commit();
        return result.recordset[0] || null;
    } catch (error) {
        await transaction.rollback().catch(() => null);
        throw error;
    }
}

module.exports = { findAll, create, changeStatus };
