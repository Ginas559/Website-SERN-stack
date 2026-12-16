const wishlistModel = require("../models/wishlistModel");
const bookModel = require("../models/bookModel");
const AppError = require("../utils/AppError");
const { requireUserId, validatePositiveInt } = require("../utils/validators");
const { handleSqlWriteError } = require("../utils/dbErrors");
const { calculateDiscountedUnitPrice } = require("../utils/pricing");

function validateBookId(id) {
    return validatePositiveInt(id, "ID sách không hợp lệ.");
}

function handleWishlistWriteError(error) {
    handleSqlWriteError(error, {
        duplicateMsg: "Trạng thái danh sách yêu thích đã thay đổi, vui lòng thử lại.",
        includeDeadlock: true
    });
}

async function getWishlist(userId) {
    requireUserId(userId);
    const wishlist = await wishlistModel.getOrCreateWishlist(userId);
    const details = await wishlistModel.getWishlistDetails(wishlist.id);

    const items = details.map((item) => ({
        bookId: item.book_id,
        title: item.title,
        author: item.author,
        price: item.price,
        discount: item.discount,
        unitPrice: calculateDiscountedUnitPrice(item.price, item.discount),
        image: item.image,
        stockQuantity: Math.max(0, Number(item.stock_quantity) || 0),
        stock: Math.max(0, Number(item.stock_quantity) || 0),
        isDeleted: item.book_is_deleted === 1,
        isAvailable: item.book_is_deleted === 0 && Number(item.stock_quantity) > 0,
        addedAt: item.added_at,
    }));

    return {
        id: wishlist.id,
        userId: wishlist.user_id,
        totalItems: items.length,
        createdAt: wishlist.createdAt,
        updatedAt: wishlist.updatedAt,
        items,
    };
}

async function addBookToWishlist(userId, bookId) {
    requireUserId(userId);
    const validBookId = validateBookId(bookId);

    const book = await bookModel.findById(validBookId);
    if (!book || book.isDelete === 1) {
        throw new AppError("Sách không tồn tại hoặc đã ngừng kinh doanh.", 404);
    }

    const wishlist = await wishlistModel.getOrCreateWishlist(userId);
    const existing = await wishlistModel.findBookInWishlist(wishlist.id, validBookId);
    if (existing) {
        return {
            message: "Sách đã có trong danh sách yêu thích.",
            isAdded: true,
            bookId: validBookId,
        };
    }

    try {
        await wishlistModel.addBook(wishlist.id, validBookId);
        return {
            message: "Thêm sách vào danh sách yêu thích thành công.",
            isAdded: true,
            bookId: validBookId,
        };
    } catch (error) {
        handleWishlistWriteError(error);
    }
}

async function removeBookFromWishlist(userId, bookId) {
    requireUserId(userId);
    const validBookId = validateBookId(bookId);

    const wishlist = await wishlistModel.findByUserId(userId);
    if (!wishlist) {
        return {
            message: "Sách đã được xóa khỏi danh sách yêu thích.",
            isDeleted: true,
            bookId: validBookId,
        };
    }

    const existing = await wishlistModel.findBookInWishlist(wishlist.id, validBookId);
    if (!existing) {
        return {
            message: "Sách đã được xóa khỏi danh sách yêu thích.",
            isDeleted: true,
            bookId: validBookId,
        };
    }

    try {
        await wishlistModel.removeBook(wishlist.id, validBookId);
        return {
            message: "Xóa sách khỏi danh sách yêu thích thành công.",
            isDeleted: true,
            bookId: validBookId,
        };
    } catch (error) {
        handleWishlistWriteError(error);
    }
}

async function clearUserWishlist(userId) {
    requireUserId(userId);

    const wishlist = await wishlistModel.findByUserId(userId);
    if (!wishlist) {
        return {
            message: "Danh sách yêu thích đã trống.",
            cleared: true,
        };
    }

    try {
        await wishlistModel.clearWishlist(wishlist.id);
        return {
            message: "Xóa toàn bộ danh sách yêu thích thành công.",
            cleared: true,
        };
    } catch (error) {
        handleWishlistWriteError(error);
    }
}

module.exports = {
    getWishlist,
    addBookToWishlist,
    removeBookFromWishlist,
    clearUserWishlist,
};

