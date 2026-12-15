const flashSaleModel = require("../models/flashSaleModel");
const bookModel = require("../models/bookModel");
const AppError = require("../utils/AppError");

function validateWindow(startsAt, endsAt) {
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
        throw new AppError("Thời gian kết thúc phải sau thời gian bắt đầu.", 400);
    }
    return { start, end };
}

async function list() {
    return await flashSaleModel.findAll();
}

async function create({ name, discountPercent, startsAt, endsAt, bookIds }) {
    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName || cleanName.length > 120) throw new AppError("Tên Flash Sale không hợp lệ.", 400);
    const rate = Number(discountPercent);
    if (!Number.isInteger(rate) || rate < 1 || rate > 100) throw new AppError("Mức giảm phải từ 1% đến 100%.", 400);
    if (!Array.isArray(bookIds) || bookIds.length === 0) throw new AppError("Chọn ít nhất một cuốn sách.", 400);
    const ids = [...new Set(bookIds.map(Number))];
    if (ids.some((id) => !Number.isInteger(id) || id <= 0) || ids.length !== bookIds.length) {
        throw new AppError("Danh sách sách không hợp lệ hoặc có ID trùng lặp.", 400);
    }
    const { start, end } = validateWindow(startsAt, endsAt);
    const existingBooks = await Promise.all(ids.map((id) => bookModel.findById(id)));
    if (existingBooks.some((book) => !book || book.isDelete)) throw new AppError("Có sách không tồn tại hoặc đã ngừng kinh doanh.", 400);
    return await flashSaleModel.create({
        name: cleanName,
        discountPercent: rate,
        startsAt: start,
        endsAt: end,
        bookIds: ids,
    });
}

async function changeStatus(id, isDeleted) {
    const saleId = Number(id);
    if (!Number.isInteger(saleId) || saleId < 1) throw new AppError("ID Flash Sale không hợp lệ.", 400);
    const sale = await flashSaleModel.changeStatus(saleId, Boolean(Number(isDeleted)));
    if (!sale) throw new AppError("Không tìm thấy chiến dịch Flash Sale.", 404);
    return sale;
}

module.exports = { list, create, changeStatus };
