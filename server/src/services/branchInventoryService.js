const branchModel = require("../models/branchModel");
const branchInventoryModel = require("../models/branchInventoryModel");
const bookModel = require("../models/bookModel");
const auditLogService = require("./auditLogService");
const AppError = require("../utils/AppError");

const MAX_INT32 = 2147483647;

function branchStockSnapshot(branchId, bookId, bookTitle, quantity) {
    return {
        branchId,
        bookId,
        bookTitle: bookTitle || null,
        quantity: quantity === null || quantity === undefined ? null : Number(quantity)
    };
}

function parsePositiveInt(value, label) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_INT32) {
        throw new AppError(`${label} không hợp lệ.`, 400);
    }
    return parsed;
}

async function getBranchInventory(branchId, options = {}) {
    const normalizedBranchId = parsePositiveInt(branchId, "Mã chi nhánh");
    const branch = await branchModel.findById(normalizedBranchId, { includeDeleted: false });
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }

    const page = options.page === undefined || options.page === "" ? 1 : Number(options.page);
    const limit = options.limit === undefined || options.limit === "" ? 20 : Number(options.limit);
    if (!Number.isInteger(page) || page <= 0) {
        throw new AppError("Số trang không hợp lệ.", 400);
    }
    if (!Number.isInteger(limit) || limit <= 0 || limit > 100) {
        throw new AppError("Số lượng mỗi trang phải từ 1 đến 100.", 400);
    }

    const lowStockOnly = options.lowStock === "1" || options.lowStock === "true" || options.lowStock === true;
    const result = await branchInventoryModel.findInventoryByBranch(normalizedBranchId, {
        search: options.search || "",
        page,
        limit,
        lowStockOnly
    });

    return {
        branch,
        ...result
    };
}

async function updateBranchBookStock(branchId, bookId, quantity, auditRequest = null) {
    const normalizedBranchId = parsePositiveInt(branchId, "Mã chi nhánh");
    const normalizedBookId = parsePositiveInt(bookId, "ID sách");
    const parsedQuantity = Number(quantity);
    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 0 || parsedQuantity > MAX_INT32) {
        throw new AppError("Số lượng tồn kho phải là số nguyên không âm.", 400);
    }

    const branch = await branchModel.findById(normalizedBranchId, { includeDeleted: false });
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }
    if (Number(branch.is_active ?? branch.isActive) !== 1) {
        throw new AppError(
            "Không thể chỉnh tồn kho của chi nhánh chưa được kích hoạt. Hãy tạo Manager đã xác minh OTP rồi kích hoạt chi nhánh.",
            409,
            undefined,
            { code: "BRANCH_NOT_ACTIVE" }
        );
    }

    const book = await bookModel.findById(normalizedBookId, { includeDeleted: false });
    if (!book) {
        throw new AppError("Không tìm thấy sách.", 404);
    }

    const previous = auditRequest
        ? await branchInventoryModel.getStockByBranch(normalizedBranchId, normalizedBookId)
        : null;

    const result = await branchInventoryModel.setStock(normalizedBranchId, normalizedBookId, parsedQuantity);

    if (auditRequest && result) {
        await auditLogService.recordBestEffort(auditRequest, {
            action: "UPDATE_BRANCH_STOCK",
            entityType: "BRANCH",
            entityId: normalizedBranchId,
            beforeData: branchStockSnapshot(normalizedBranchId, normalizedBookId, book.title, previous?.quantity ?? null),
            afterData: branchStockSnapshot(normalizedBranchId, normalizedBookId, book.title, result.quantity)
        });
    }

    return result;
}

async function getBookBranchStocks(bookId) {
    const normalizedBookId = parsePositiveInt(bookId, "ID sách");
    return branchInventoryModel.getStockSummaryByBook(normalizedBookId);
}

module.exports = {
    getBranchInventory,
    updateBranchBookStock,
    getBookBranchStocks
};
