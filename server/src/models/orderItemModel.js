const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");

const orderItemColumns = "order_id, book_id, quantity, total, book_title, book_author, book_isbn, book_publisher, book_publication_year, book_edition, book_image, book_unit_price, book_original_unit_price, book_applied_discount_percent, book_promotion_type, createdAt, updatedAt";
const insertedOrderItemColumns = "INSERTED.order_id, INSERTED.book_id, INSERTED.quantity, INSERTED.total, INSERTED.book_title, INSERTED.book_author, INSERTED.book_isbn, INSERTED.book_publisher, INSERTED.book_publication_year, INSERTED.book_edition, INSERTED.book_image, INSERTED.book_unit_price, INSERTED.book_original_unit_price, INSERTED.book_applied_discount_percent, INSERTED.book_promotion_type, INSERTED.createdAt, INSERTED.updatedAt";

function handleOrderItemWriteError(error) {
    if (error && (error.number === 2601 || error.number === 2627)) {
        throw new AppError("Cuốn sách này đã tồn tại trong chi tiết đơn hàng.", 409, error);
    }
    if (error && error.number === 547) {
        throw new AppError("Ràng buộc chi tiết đơn hàng không hợp lệ (đơn hàng hoặc cuốn sách không tồn tại).", 400, error);
    }
    throw error;
}

async function create({
    orderId,
    bookId,
    quantity,
    total,
    bookTitle = null,
    bookAuthor = null,
    bookIsbn = null,
    bookPublisher = null,
    bookPublicationYear = null,
    bookEdition = null,
    bookImage = null,
    bookUnitPrice = null,
    bookOriginalUnitPrice = null,
    bookAppliedDiscountPercent = 0,
    bookPromotionType = "NONE",
}, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;

    try {
        const req = new sql.Request(executor);
        const result = await req
            .input("order_id", sql.Char(36), orderId)
            .input("book_id", sql.Int, Number(bookId))
            .input("quantity", sql.Int, Math.max(1, Number(quantity) || 1))
            .input("total", sql.Int, Math.max(0, Number(total) || 0))
            .input("book_title", sql.NVarChar(255), bookTitle)
            .input("book_author", sql.NVarChar(255), bookAuthor)
            .input("book_isbn", sql.VarChar(13), bookIsbn)
            .input("book_publisher", sql.NVarChar(255), bookPublisher)
            .input("book_publication_year", sql.SmallInt, bookPublicationYear)
            .input("book_edition", sql.NVarChar(100), bookEdition)
            .input("book_image", sql.VarChar(255), bookImage)
            .input(
                "book_unit_price",
                sql.Int,
                bookUnitPrice === null || bookUnitPrice === undefined
                    ? Math.round((Number(total) || 0) / Math.max(1, Number(quantity) || 1))
                    : Number(bookUnitPrice)
            )
            .input("book_original_unit_price", sql.Int, Math.max(0, Number(bookOriginalUnitPrice) || 0))
            .input("book_applied_discount_percent", sql.TinyInt, Math.max(0, Math.min(100, Number(bookAppliedDiscountPercent) || 0)))
            .input("book_promotion_type", sql.VarChar(20), bookPromotionType)
            .query(`INSERT INTO dbo.order_details (order_id, book_id, quantity, total, book_title, book_author, book_isbn, book_publisher, book_publication_year, book_edition, book_image, book_unit_price, book_original_unit_price, book_applied_discount_percent, book_promotion_type, createdAt, updatedAt)
                    OUTPUT ${insertedOrderItemColumns}
                    VALUES (@order_id, @book_id, @quantity, @total, @book_title, @book_author, @book_isbn, @book_publisher, @book_publication_year, @book_edition, @book_image, @book_unit_price, @book_original_unit_price, @book_applied_discount_percent, @book_promotion_type, GETDATE(), GETDATE())`);
        return result.recordset[0];
    } catch (error) {
        handleOrderItemWriteError(error);
    }
}

async function createMany(orderId, items = [], transaction = null) {
    if (!Array.isArray(items)) return [];

    const consolidatedMap = new Map();
    for (const item of items) {
        const bookId = Number(item.bookId || item.book_id || item.id);
        if (!Number.isInteger(bookId) || bookId <= 0) continue;
        const quantity = Math.max(1, Number(item.quantity) || 1);
        const total = Math.max(0, Number(item.total) || 0);
        const snapshot = {
            bookTitle: item.bookTitle ?? item.book_title ?? null,
            bookAuthor: item.bookAuthor ?? item.book_author ?? null,
            bookIsbn: item.bookIsbn ?? item.isbn ?? item.book_isbn ?? null,
            bookPublisher: item.bookPublisher ?? item.publisher ?? item.book_publisher ?? null,
            bookPublicationYear: item.bookPublicationYear ?? item.publication_year ?? item.book_publication_year ?? null,
            bookEdition: item.bookEdition ?? item.edition ?? item.book_edition ?? null,
            bookImage: item.bookImage ?? item.image ?? item.book_image ?? null,
            bookUnitPrice: item.bookUnitPrice ?? item.unitPrice ?? item.book_unit_price ?? null,
            bookOriginalUnitPrice: item.bookOriginalUnitPrice ?? item.originalUnitPrice ?? item.book_original_unit_price ?? item.bookUnitPrice ?? item.unitPrice ?? null,
            bookAppliedDiscountPercent: item.bookAppliedDiscountPercent ?? item.appliedDiscount ?? item.book_applied_discount_percent ?? 0,
            bookPromotionType: item.bookPromotionType ?? item.appliedPromotionType ?? item.book_promotion_type ?? "NONE",
        };

        if (consolidatedMap.has(bookId)) {
            const existing = consolidatedMap.get(bookId);
            existing.quantity += quantity;
            existing.total += total;
        } else {
            consolidatedMap.set(bookId, { orderId, bookId, quantity, total, ...snapshot });
        }
    }

    const createdItems = [];
    for (const item of consolidatedMap.values()) {
        const created = await create(item, transaction);
        createdItems.push(created);
    }
    return createdItems;
}

async function findByOrderId(orderId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("order_id", sql.Char(36), orderId)
        .query(`SELECT 
                    od.order_id,
                    od.book_id,
                    od.quantity,
                    od.total,
                    od.book_title,
                    od.book_author,
                    od.book_isbn,
                    od.book_publisher,
                    od.book_publication_year,
                    od.book_edition,
                    od.book_image,
                    od.book_unit_price,
                    od.book_original_unit_price,
                    od.book_applied_discount_percent,
                    od.book_promotion_type,
                    od.createdAt,
                    od.updatedAt,
                    COALESCE(od.book_title, b.title) AS title,
                    COALESCE(od.book_author, b.author) AS author,
                    COALESCE(od.book_unit_price, b.price) AS price,
                    COALESCE(od.book_original_unit_price, b.price) AS original_unit_price,
                    COALESCE(od.book_applied_discount_percent, 0) AS applied_discount_percent,
                    COALESCE(od.book_promotion_type, 'UNKNOWN') AS promotion_type,
                    COALESCE(od.book_image, b.image) AS image,
                    b.discount AS book_discount,
                    b.quantity AS stock_quantity,
                    b.isDelete AS book_is_deleted
                FROM dbo.order_details od
                LEFT JOIN dbo.books b ON od.book_id = b.id
                WHERE od.order_id = @order_id
                ORDER BY od.createdAt ASC`);
    return result.recordset;
}

async function findByOrderIdAndBookId(orderId, bookId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("order_id", sql.Char(36), orderId)
        .input("book_id", sql.Int, Number(bookId))
        .query(`SELECT ${orderItemColumns}
                FROM dbo.order_details
                WHERE order_id = @order_id AND book_id = @book_id`);
    return result.recordset[0] || null;
}

async function deleteByOrderId(orderId, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const req = new sql.Request(executor);
    const result = await req
        .input("order_id", sql.Char(36), orderId)
        .query("DELETE FROM dbo.order_details WHERE order_id = @order_id");
    return result.rowsAffected[0];
}

async function findByOrderIds(orderIds = []) {
    if (!Array.isArray(orderIds) || orderIds.length === 0) return [];
    const pool = await connectDB();
    const req = pool.request();
    const paramNames = orderIds.map((id, index) => {
        const pName = `orderId_${index}`;
        req.input(pName, sql.Char(36), id);
        return `@${pName}`;
    });
    const result = await req.query(`SELECT 
                                        od.order_id,
                                        od.book_id,
                                        od.quantity,
                                        od.total,
                                        od.book_title,
                                        od.book_author,
                                        od.book_isbn,
                                        od.book_publisher,
                                        od.book_publication_year,
                                        od.book_edition,
                                        od.book_image,
                                        od.book_unit_price,
                                        od.book_original_unit_price,
                                        od.book_applied_discount_percent,
                                        od.book_promotion_type,
                                        od.createdAt,
                                        od.updatedAt,
                                        COALESCE(od.book_title, b.title) AS title,
                                        COALESCE(od.book_author, b.author) AS author,
                                        COALESCE(od.book_unit_price, b.price) AS price,
                                        COALESCE(od.book_original_unit_price, b.price) AS original_unit_price,
                                        COALESCE(od.book_applied_discount_percent, 0) AS applied_discount_percent,
                                        COALESCE(od.book_promotion_type, 'UNKNOWN') AS promotion_type,
                                        COALESCE(od.book_image, b.image) AS image,
                                        b.discount AS book_discount,
                    b.quantity AS stock_quantity,
                    b.isDelete AS book_is_deleted
                                    FROM dbo.order_details od
                                    LEFT JOIN dbo.books b ON od.book_id = b.id
                                    WHERE od.order_id IN (${paramNames.join(",")})
                                    ORDER BY od.createdAt ASC`);
    return result.recordset;
}

module.exports = {
    create,
    createMany,
    findByOrderId,
    findByOrderIds,
    findByOrderIdAndBookId,
    deleteByOrderId,
    handleOrderItemWriteError
};

