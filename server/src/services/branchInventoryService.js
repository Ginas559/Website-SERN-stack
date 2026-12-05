const branchModel = require("../models/branchModel");
const branchInventoryModel = require("../models/branchInventoryModel");
const bookModel = require("../models/bookModel");
const AppError = require("../utils/AppError");

const MAX_INT32 = 2147483647;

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

async function updateBranchBookStock(branchId, bookId, quantity) {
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

    const book = await bookModel.findById(normalizedBookId, { includeDeleted: false });
    if (!book) {
        throw new AppError("Không tìm thấy sách.", 404);
    }

    return branchInventoryModel.setStock(normalizedBranchId, normalizedBookId, parsedQuantity);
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
