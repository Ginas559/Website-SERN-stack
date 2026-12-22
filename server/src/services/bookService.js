const bookModel = require("../models/bookModel");
const branchModel = require("../models/branchModel");
const branchInventoryModel = require("../models/branchInventoryModel");
const AppError = require("../utils/AppError");
const MAX_INT32 = 2147483647;
const { sql, connectDB } = require("../config/connectDB");
const auditLogService = require("./auditLogService");
const cloudinaryService = require("./cloudinaryService");
const aiSearchClient = require("./aiSearchClient");
const { markBookDirty } = require("./aiIndexSync");
const { applyEffectivePricing } = require("../utils/pricing");

function bookAuditSnapshot(book) {
    if (!book) return null;
    return {
        id: book.id,
        title: book.title,
        isDelete: book.isDelete,
    };
}


function validateBookId(id) {
    const bookId = Number(id);
    if (!Number.isInteger(bookId) || bookId <= 0 || bookId > MAX_INT32) {
        throw new AppError("ID sách không hợp lệ.", 400);
    }
    return bookId;
}

function validateNumber(value, field, { min, max } = {}) {
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
        throw new AppError(field, 400);
    }
    if (typeof value !== "number" && typeof value !== "string") {
        throw new AppError(field, 400);
    }
    if (typeof value === "string" && !/^[-+]?\d+$/.test(value)) {
        throw new AppError(field, 400);
    }
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isSafeInteger(number) || !Number.isInteger(number) || number > MAX_INT32 ||
        (min !== undefined && number < min) || (max !== undefined && number > max)) {
        throw new AppError(field, 400);
    }
    return number;
}

function normalizePagination(options = {}) {
    const page = options.page === undefined || options.page === null || options.page === ""
        ? 1
        : Number(options.page);
    const limit = options.limit === undefined ? 10 : Number(options.limit);

    if (!Number.isFinite(page) || !Number.isInteger(page) || page <= 0 || page > MAX_INT32) {
        throw new AppError("Số trang không hợp lệ.", 400);
    }
    if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit <= 0 || limit > 100) {
        throw new AppError("Số lượng mỗi trang phải là số nguyên từ 1 đến 100.", 400);
    }

    return { page, limit };
}

function validatePublicationDate(value) {
    if (value === null || value === undefined) return null;
    const isoDatePattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
    if (typeof value !== "string" || !isoDatePattern.test(value) || Number.isNaN(Date.parse(value))) {
        throw new AppError("Ngày xuất bản không hợp lệ.", 400);
    }
    const [year, month, day] = value.slice(0, 10).split("-").map(Number);
    const normalizedDate = new Date(Date.UTC(year, month - 1, day));
    if (normalizedDate.getUTCFullYear() !== year || normalizedDate.getUTCMonth() !== month - 1 || normalizedDate.getUTCDate() !== day) {
        throw new AppError("Ngày xuất bản không hợp lệ.", 400);
    }
    return value;
}

function validatePublicationDateWithinYear(value, publicationYear) {
    const normalizedDate = validatePublicationDate(value);
    if (!normalizedDate) return null;
    if (publicationYear === null || publicationYear === undefined || publicationYear === "") {
        throw new AppError("Cần nhập năm xuất bản trước khi chọn ngày xuất bản.", 400);
    }
    const normalizedYear = Number(publicationYear);
    if (!Number.isInteger(normalizedYear)) {
        throw new AppError("Năm xuất bản không hợp lệ.", 400);
    }
    const dateYear = Number(normalizedDate.slice(0, 4));
    if (dateYear !== normalizedYear) {
        throw new AppError(`Ngày xuất bản phải nằm trong năm ${normalizedYear}.`, 400);
    }
    return normalizedDate;
}

function validateOptionalText(value, field, maxLength) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value !== "string") {
        throw new AppError(field, 400);
    }
    const normalizedValue = value.trim();
    if (normalizedValue.length > maxLength) {
        throw new AppError(field, 400);
    }
    return normalizedValue;
}

function isDuplicateIsbnError(error) {
    const errors = [
        error,
        error?.originalError,
        ...(Array.isArray(error?.precedingErrors) ? error.precedingErrors : []),
    ].filter(Boolean);

    return errors.some((candidate) => {
        const number = candidate.number
            ?? candidate.info?.number
            ?? candidate.originalError?.info?.number;
        if (number !== 2601 && number !== 2627) return false;

        const message = [
            candidate.message,
            candidate.originalError?.message,
            candidate.info?.message,
        ].filter((value) => typeof value === "string").join(" ");

        return message.includes("UX_books_isbn_active");
    });
}

function duplicateIsbnError(error) {
    return new AppError("ISBN này đã được gán cho một ấn phẩm đang kinh doanh.", 409, error);
}

function normalizeIsbn13(value) {
    if (typeof value !== "string") {
        throw new AppError("ISBN-13 không hợp lệ.", 400);
    }
    const isbn = value.replace(/[\s-]/g, "");
    if (!/^\d{13}$/.test(isbn) || (!isbn.startsWith("978") && !isbn.startsWith("979"))) {
        throw new AppError("ISBN phải là mã ISBN-13 hợp lệ bắt đầu bằng 978 hoặc 979.", 400);
    }
    const checksum = isbn
        .slice(0, 12)
        .split("")
        .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    const expectedCheckDigit = (10 - (checksum % 10)) % 10;
    if (expectedCheckDigit !== Number(isbn[12])) {
        throw new AppError("ISBN-13 không hợp lệ do sai chữ số kiểm tra.", 400);
    }
    return isbn;
}

function validateRequiredText(value, emptyMessage, lengthMessage) {
    if (typeof value !== "string") {
        throw new AppError(emptyMessage, 400);
    }
    const normalizedValue = value.trim();
    if (!normalizedValue) {
        throw new AppError(emptyMessage, 400);
    }
    if (normalizedValue.length > 255) {
        throw new AppError(lengthMessage, 400);
    }
    return normalizedValue;
}

function validateCategoryIds(categoryIds) {
    if (!Array.isArray(categoryIds)) {
        throw new AppError("Danh sách thể loại phải là mảng ID.", 400);
    }
    const normalizedIds = categoryIds.map((id) => validateNumber(id, "Mỗi ID thể loại phải là số nguyên dương.", { min: 1 }));
    return [...new Set(normalizedIds)];
}

async function createBook({
    title,
    author,
    isbn,
    publisher,
    publication_year = null,
    edition = null,
    price,
    description = null,
    image = null,
    publication_date = null,
    quantity = 0,
    discount = 0,
    categoryIds = [],
}, { imageBuffer } = {}) {
    const normalizedTitle = validateRequiredText(title, "Tiêu đề sách không được để trống.", "Tiêu đề sách không được vượt quá 255 ký tự.");
    const normalizedAuthor = validateRequiredText(author, "Tên tác giả không được để trống.", "Tên tác giả không được vượt quá 255 ký tự.");
    const normalizedIsbn = normalizeIsbn13(isbn);
    const normalizedPublisher = validateRequiredText(publisher, "Nhà xuất bản không được để trống.", "Nhà xuất bản không được vượt quá 255 ký tự.");
    const normalizedPublicationYear = publication_year === null || publication_year === undefined
        ? null
        : validateNumber(publication_year, "Năm xuất bản phải từ 1000 đến 2100.", { min: 1000, max: 2100 });
    const normalizedPublicationDate = validatePublicationDateWithinYear(publication_date, normalizedPublicationYear);
    const normalizedEdition = validateOptionalText(edition, "Phiên bản sách không hợp lệ.", 100);
    const normalizedCategoryIds = validateCategoryIds(categoryIds);
    const normalizedDescription = validateOptionalText(description, "Mô tả sách không hợp lệ.", 4000);
    const normalizedImage = validateOptionalText(image, "Ảnh sách không hợp lệ.", 255);
    const normalizedPrice = validateNumber(price, "Giá bán sách phải lớn hơn 0.", { min: 1 });
    const normalizedQuantity = validateNumber(quantity, "Số lượng tồn kho không được nhỏ hơn 0.", { min: 0 });
    const normalizedDiscount = validateNumber(discount, "Tỉ lệ giảm giá phải từ 0% đến 100%.", { min: 0, max: 100 });

    const activeBook = await bookModel.findByIsbn(normalizedIsbn, { includeDeleted: false });
    if (activeBook) {
        throw duplicateIsbnError();
    }

    let createdBook;
    try {
        createdBook = await cloudinaryService.persistUploadedImage(
            imageBuffer,
            "website/books",
            (uploadedImageUrl) => bookModel.create({
                title: normalizedTitle,
                author: normalizedAuthor,
                isbn: normalizedIsbn,
                publisher: normalizedPublisher,
                publication_year: normalizedPublicationYear,
                edition: normalizedEdition,
                price: normalizedPrice,
                description: normalizedDescription,
                image: uploadedImageUrl || normalizedImage,
                publication_date: normalizedPublicationDate,
                quantity: normalizedQuantity,
                discount: normalizedDiscount,
                categoryIds: normalizedCategoryIds,
            })
        );
    } catch (error) {
        if (isDuplicateIsbnError(error)) {
            throw duplicateIsbnError(error);
        }
        throw error;
    }

    markBookDirty(createdBook?.id);
    return createdBook;
}

async function updateBook(id, updateData, { imageBuffer } = {}) {
    const bookId = validateBookId(id);
    if (updateData === null || typeof updateData !== "object" || Array.isArray(updateData)) {
        throw new AppError("Dữ liệu cập nhật không hợp lệ.", 400);
    }

    const existingBook = await bookModel.findById(bookId, { includeDeleted: true });
    if (!existingBook) {
        throw new AppError("Không tìm thấy ấn phẩm sách yêu cầu.", 404);
    }
    if (existingBook.isDelete) {
        throw new AppError("Không thể chỉnh sửa sách đã ẩn. Hãy khôi phục sách trước.", 400);
    }

    const payload = {};
    if (updateData.title !== undefined) {
        payload.title = validateRequiredText(updateData.title, "Tiêu đề sách không được để trống.", "Tiêu đề sách không được vượt quá 255 ký tự.");
    }
    if (updateData.author !== undefined) {
        payload.author = validateRequiredText(updateData.author, "Tên tác giả không được để trống.", "Tên tác giả không được vượt quá 255 ký tự.");
    }
    if (updateData.isbn !== undefined) {
        payload.isbn = normalizeIsbn13(updateData.isbn);
        const activeBook = await bookModel.findByIsbn(payload.isbn, { includeDeleted: false });
        if (activeBook && Number(activeBook.id) !== bookId) {
            throw duplicateIsbnError();
        }
    }
    if (updateData.publisher !== undefined) payload.publisher = validateRequiredText(updateData.publisher, "Nhà xuất bản không được để trống.", "Nhà xuất bản không được vượt quá 255 ký tự.");
    if (updateData.publication_year !== undefined) {
        payload.publication_year = updateData.publication_year === null
            ? null
            : validateNumber(updateData.publication_year, "Năm xuất bản phải từ 1000 đến 2100.", { min: 1000, max: 2100 });
    }
    if (updateData.edition !== undefined) payload.edition = validateOptionalText(updateData.edition, "Phiên bản sách không hợp lệ.", 100);
    if (updateData.price !== undefined) payload.price = validateNumber(updateData.price, "Giá bán sách phải lớn hơn 0.", { min: 1 });
    if (updateData.description !== undefined) payload.description = validateOptionalText(updateData.description, "Mô tả sách không hợp lệ.", 4000);
    if (updateData.image !== undefined) payload.image = validateOptionalText(updateData.image, "Ảnh sách không hợp lệ.", 255);
    if (updateData.publication_date !== undefined) {
        const effectivePublicationYear = payload.publication_year !== undefined
            ? payload.publication_year
            : existingBook.publication_year;
        payload.publication_date = validatePublicationDateWithinYear(updateData.publication_date, effectivePublicationYear);
    }
    if (updateData.quantity !== undefined) payload.quantity = validateNumber(updateData.quantity, "Số lượng tồn kho không được nhỏ hơn 0.", { min: 0 });
    if (updateData.discount !== undefined) payload.discount = validateNumber(updateData.discount, "Tỉ lệ giảm giá phải từ 0% đến 100%.", { min: 0, max: 100 });

    const categoryIds = updateData.categoryIds === undefined
        ? null
        : validateCategoryIds(updateData.categoryIds);
    let updatedBook;
    try {
        updatedBook = await cloudinaryService.persistUploadedImage(
            imageBuffer,
            "website/books",
            async (uploadedImageUrl) => {
                const fields = uploadedImageUrl
                    ? { ...payload, image: uploadedImageUrl }
                    : payload;
                const result = await bookModel.update(bookId, fields, categoryIds);
                if (!result) {
                    throw new AppError("Sách không còn ở trạng thái có thể chỉnh sửa.", 409);
                }
                return result;
            }
        );
    } catch (error) {
        if (isDuplicateIsbnError(error)) {
            throw duplicateIsbnError(error);
        }
        throw error;
    }
    if (!updatedBook) {
        throw new AppError("Sách không còn ở trạng thái có thể chỉnh sửa.", 409);
    }
    markBookDirty(bookId);
    return await bookModel.findById(bookId);
}

async function changeBookStatus(id, isDelete, auditRequest = null) {
    const bookId = validateBookId(id);

    const existingBook = await bookModel.findById(bookId, { includeDeleted: true });
    if (!existingBook) {
        throw new AppError("Không tìm thấy ấn phẩm sách yêu cầu.", 404);
    }

    const flag = Number(isDelete);
    if (flag !== 0 && flag !== 1) {
        throw new AppError("Trạng thái isDelete phải là 0 hoặc 1.", 400);
    }
    if (flag === existingBook.isDelete) {
        return {
            message: flag === 1 ? "Sách đã được ẩn." : "Sách đang được kinh doanh.",
            isDelete: flag,
        };
    }
    if (flag === 0 && existingBook.isbn) {
        const normalizedIsbn = normalizeIsbn13(existingBook.isbn);
        const activeBook = await bookModel.findByIsbn(normalizedIsbn, { includeDeleted: false });
        if (activeBook && Number(activeBook.id) !== bookId) {
            throw duplicateIsbnError();
        }
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const changedBook = flag === 1
            ? await bookModel.softDelete(bookId, transaction)
            : await bookModel.restore(bookId, transaction);
        if (!changedBook) throw new AppError("Trạng thái sách đã thay đổi, vui lòng thử lại.", 409);
        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: flag === 1 ? "ARCHIVE_BOOK" : "RESTORE_BOOK",
                entityType: "BOOK",
                entityId: bookId,
                beforeData: bookAuditSnapshot(existingBook),
                afterData: bookAuditSnapshot(changedBook),
            }, transaction);
        }
        await transaction.commit();
        markBookDirty(bookId);
        return { message: flag === 1 ? "Ngừng kinh doanh sách thành công." : "Khôi phục kinh doanh sách thành công.", isDelete: flag };
    } catch (error) {
        await transaction.rollback().catch(() => null);
        if (isDuplicateIsbnError(error)) {
            throw duplicateIsbnError(error);
        }
        throw error;
    }
}

async function resolveBranchContext(rawBranchId, { activeOnly = false } = {}) {
    if (rawBranchId !== undefined && rawBranchId !== null && rawBranchId !== "") {
        const branchId = Number(rawBranchId);
        if (!Number.isInteger(branchId) || branchId <= 0 || branchId > MAX_INT32) {
            throw new AppError("Mã chi nhánh không hợp lệ.", 400);
        }
        const branch = await branchModel.findById(branchId, { includeDeleted: false });
        if (!branch || (activeOnly && !branch.is_active)) {
            throw new AppError("Không tìm thấy chi nhánh.", 404);
        }
        return { branch, explicit: true };
    }
    const defaultBranch = await branchModel.findDefault();
    return { branch: defaultBranch, explicit: false };
}

function applyBranchStockToBook(book, branch, stockQuantity, explicit) {
    if (!book || !branch) return book;
    const totalQuantity = Number(book.quantity) || 0;
    const branchQuantity = Number(stockQuantity) || 0;
    return {
        ...book,
        branch_id: branch.id,
        branch_quantity: branchQuantity,
        total_quantity: totalQuantity,
        quantity: explicit ? branchQuantity : totalQuantity,
    };
}

async function getBookById(id, options = {}) {
    const bookId = validateBookId(id);
    const book = await bookModel.findById(bookId, { includeDeleted: true });
    if (!book) {
        throw new AppError("Không tìm thấy ấn phẩm sách yêu cầu.", 404);
    }
    const { branch, explicit } = await resolveBranchContext(options.branchId, { activeOnly: false });
    const branchStocks = await branchInventoryModel.getStockSummaryByBook(bookId);
    const matchedStock = branch ? branchStocks.find((item) => Number(item.branch_id) === Number(branch.id)) : null;
    const enrichedBook = applyEffectivePricing(applyBranchStockToBook(book, branch, matchedStock?.quantity ?? 0, explicit));
    return {
        ...enrichedBook,
        branchStocks,
    };
}

async function getClientBooks(options = {}) {
    const { page, limit } = normalizePagination(options);

    let minPrice = null;
    let maxPrice = null;

    if (options.minPrice !== undefined) {
        if (options.minPrice === null || (typeof options.minPrice === "string" && !options.minPrice.trim())) {
            throw new AppError("Giá tối thiểu không hợp lệ.", 400);
        }
        minPrice = Number(options.minPrice);
        if (!Number.isFinite(minPrice) || !Number.isInteger(minPrice) || minPrice < 0 || minPrice > MAX_INT32) {
            throw new AppError("Giá tối thiểu không hợp lệ.", 400);
        }
    }

    if (options.maxPrice !== undefined) {
        if (options.maxPrice === null || (typeof options.maxPrice === "string" && !options.maxPrice.trim())) {
            throw new AppError("Giá tối đa không hợp lệ.", 400);
        }
        maxPrice = Number(options.maxPrice);
        if (!Number.isFinite(maxPrice) || !Number.isInteger(maxPrice) || maxPrice < 0 || maxPrice > MAX_INT32) {
            throw new AppError("Giá tối đa không hợp lệ.", 400);
        }
    }

    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
        throw new AppError("Giá tối thiểu không được lớn hơn giá tối đa.", 400);
    }

    let categoryId = null;
    if (options.categoryId !== undefined && options.categoryId !== null && options.categoryId !== "") {
        categoryId = Number(options.categoryId);
        if (Number.isNaN(categoryId) || !Number.isInteger(categoryId) || categoryId <= 0 || categoryId > MAX_INT32) {
            throw new AppError("ID thể loại không hợp lệ.", 400);
        }
    }

    const allowedSorts = ["newest", "oldest", "price_asc", "price_desc", "discount"];
    const sort = allowedSorts.includes(options.sort) ? options.sort : "newest";

    const search = typeof options.search === "string" ? options.search.trim() : "";

    const { branch, explicit } = await resolveBranchContext(options.branchId, { activeOnly: true });

    const modelOptions = {
        page,
        limit,
        search,
        categoryId,
        minPrice,
        maxPrice,
        sort,
        includeDeleted: false,
    };
    const result = options.bookIds === undefined
        ? await bookModel.findAllClient(modelOptions)
        : await bookModel.findClientBooksByIds(options.bookIds, modelOptions);
    result.books = result.books.map((book) => applyEffectivePricing(book));

    if (branch && result.books.length > 0) {
        const stockMap = await branchInventoryModel.getStockByBranchMap(
            branch.id,
            result.books.map((book) => book.id)
        );
        result.books = result.books.map((book) =>
            applyBranchStockToBook(book, branch, stockMap.get(Number(book.id)) ?? 0, explicit)
        );
    }

    return result;
}

async function getSemanticClientBooks(options = {}) {
    const query = typeof options.query === "string" ? options.query.trim() : "";
    if (!query || query.length > 2000) {
        throw new AppError("Truy vấn tìm kiếm ngữ nghĩa không hợp lệ.", 400);
    }

    const topK = options.topK === undefined ? 5 : Number(options.topK);
    if (!Number.isInteger(topK) || topK < 1 || topK > 20) {
        throw new AppError("topK phải là số nguyên từ 1 đến 20.", 400);
    }

    // Khi có bộ lọc, FAISS phải trả nhiều ứng viên hơn topK vì SQL sẽ loại bớt;
    // giới hạn 20 là mức tối đa AI service nhận cho một truy vấn.
    const semanticFiltersActive = ["categoryId", "minPrice", "maxPrice"].some((field) => {
        const value = options[field];
        return value !== undefined && value !== null && value !== "";
    });
    const candidateTopK = semanticFiltersActive
        ? Math.min(20, Math.max(topK * 4, 20))
        : topK;

    const candidates = await aiSearchClient.searchBooks({ query, topK: candidateTopK });
    const candidateIds = candidates.map((candidate) => candidate.bookId);
    const rankById = new Map(candidates.map((candidate, rank) => [
        candidate.bookId,
        { rank, score: candidate.score },
    ]));

    const result = await getClientBooks({
        ...options,
        search: "",
        page: 1,
        limit: candidateIds.length || topK,
        sort: "newest",
        bookIds: candidateIds,
    });

    result.books = result.books
        .map((book) => ({
            ...book,
            similarityScore: rankById.get(Number(book.id))?.score,
        }))
        .sort((left, right) =>
            rankById.get(Number(left.id)).rank - rankById.get(Number(right.id)).rank
        )
        .slice(0, topK);

    result.total = result.books.length;
    if (result.limit !== undefined) {
        result.limit = topK;
    }
    if (result.totalPages !== undefined) {
        result.totalPages = result.books.length > 0 ? 1 : 0;
    }

    return result;
}

async function getClientBookDetail(id, relatedLimit = 4, options = {}) {
    const bookId = validateBookId(id);
    const book = await bookModel.findByIdClient(bookId);
    if (!book || book.isDelete) {
        throw new AppError("Không tìm thấy ấn phẩm sách yêu cầu.", 404);
    }
    const { branch, explicit } = await resolveBranchContext(options.branchId, { activeOnly: true });
    const branchStocks = await branchInventoryModel.getStockSummaryByBook(bookId);
    const matchedStock = branch ? branchStocks.find((item) => Number(item.branch_id) === Number(branch.id)) : null;
    const enrichedBook = applyEffectivePricing(applyBranchStockToBook(book, branch, matchedStock?.quantity ?? 0, explicit));

    const categoryIds = (book.categories || []).map((cat) => cat.id);
    const relatedBooks = await bookModel.findRelatedBooks(bookId, categoryIds, relatedLimit);
    return {
        ...enrichedBook,
        branchStocks,
        relatedBooks,
    };
}

async function lookupBookByIsbn(isbn) {
    const normalizedIsbn = normalizeIsbn13(isbn);
    const matchedBook = await bookModel.findByIsbn(normalizedIsbn, { includeDeleted: true });

    if (!matchedBook) {
        return { found: false, status: "NOT_FOUND", isbn: normalizedIsbn };
    }

    if (matchedBook.isDelete) {
        return { found: false, status: "INACTIVE", isbn: normalizedIsbn };
    }

    const book = await bookModel.findById(matchedBook.id);
    return {
        found: true,
        status: Number(book.quantity) > 0 ? "AVAILABLE" : "OUT_OF_STOCK",
        isbn: normalizedIsbn,
        book: {
            id: book.id,
            title: book.title,
            author: book.author,
            isbn: book.isbn,
            publisher: book.publisher,
            publication_year: book.publication_year,
            edition: book.edition,
            price: book.price,
            description: book.description,
            image: book.image,
            publication_date: book.publication_date,
            quantity: book.quantity,
            discount: book.discount,
            categories: book.categories,
        },
    };
}

async function getAdminBooks(options = {}) {
    const { page, limit } = normalizePagination(options);

    let isDelete = null;
    if (options.isDelete !== undefined && options.isDelete !== null && options.isDelete !== "") {
        const parsedIsDelete = Number(options.isDelete);
        if (parsedIsDelete === 0 || parsedIsDelete === 1) {
            isDelete = parsedIsDelete;
        } else {
            throw new AppError("Trạng thái isDelete không hợp lệ.", 400);
        }
    }

    let minPrice = null;
    let maxPrice = null;

    if (options.minPrice !== undefined && options.minPrice !== null && options.minPrice !== "") {
        minPrice = Number(options.minPrice);
        if (Number.isNaN(minPrice) || minPrice < 0) {
            throw new AppError("Giá tối thiểu không hợp lệ.", 400);
        }
    }

    if (options.maxPrice !== undefined && options.maxPrice !== null && options.maxPrice !== "") {
        maxPrice = Number(options.maxPrice);
        if (Number.isNaN(maxPrice) || maxPrice < 0) {
            throw new AppError("Giá tối đa không hợp lệ.", 400);
        }
    }

    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
        throw new AppError("Giá tối thiểu không được lớn hơn giá tối đa.", 400);
    }

    let categoryId = null;
    if (options.categoryId !== undefined && options.categoryId !== null && options.categoryId !== "") {
        categoryId = Number(options.categoryId);
        if (Number.isNaN(categoryId) || !Number.isInteger(categoryId) || categoryId <= 0) {
            throw new AppError("ID thể loại không hợp lệ.", 400);
        }
    }

    const allowedSorts = ["newest", "oldest", "price_asc", "price_desc", "discount"];
    const sort = allowedSorts.includes(options.sort) ? options.sort : "newest";

    const search = typeof options.search === "string" ? options.search.trim() : "";

    const { branch, explicit } = await resolveBranchContext(options.branchId, { activeOnly: false });

    const result = await bookModel.findAll({
        page,
        limit,
        search,
        categoryId,
        minPrice,
        maxPrice,
        sort,
        includeDeleted: true,
        isDelete,
    });

    if (branch && result.books.length > 0) {
        const stockMap = await branchInventoryModel.getStockByBranchMap(
            branch.id,
            result.books.map((book) => book.id)
        );
        result.books = result.books.map((book) =>
            applyBranchStockToBook(book, branch, stockMap.get(Number(book.id)) ?? 0, explicit)
        );
    }

    return result;
}

module.exports = {
    createBook,
    updateBook,
    changeBookStatus,
    getBookById,
    getClientBooks,
    getSemanticClientBooks,
    getClientBookDetail,
    lookupBookByIsbn,
    getAdminBooks,
};
