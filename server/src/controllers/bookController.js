const bookService = require("../services/bookService");
const auditLogService = require("../services/auditLogService");

function bookSnapshot(book) {
    if (!book) return null;
    return {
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
        isDelete: book.isDelete,
    };
}

async function create(req, res) {
    const book = await bookService.createBook(req.body, { imageBuffer: req.file?.buffer });
    await auditLogService.recordBestEffort(req, {
        action: "CREATE_BOOK",
        entityType: "BOOK",
        entityId: book.id,
        afterData: bookSnapshot(book),
    });
    res.status(201).json(book);
}

async function update(req, res) {
    const beforeBook = await bookService.getBookById(req.params.id);
    const book = await bookService.updateBook(req.params.id, req.body, { imageBuffer: req.file?.buffer });
    await auditLogService.recordBestEffort(req, {
        action: "UPDATE_BOOK",
        entityType: "BOOK",
        entityId: book.id,
        beforeData: bookSnapshot(beforeBook),
        afterData: bookSnapshot(book),
    });
    res.json(book);
}

async function changeStatus(req, res) {
    const result = await bookService.changeBookStatus(req.params.id, req.body.isDelete, req);
    res.json(result);
}

async function getById(req, res) {
    const book = await bookService.getBookById(req.params.id, { branchId: req.query.branchId });
    res.json(book);
}

async function getAllClient(req, res) {
    const books = await bookService.getClientBooks(req.query);
    res.json(books);
}

async function semanticSearch(req, res) {
    const books = await bookService.getSemanticClientBooks(req.body);
    res.json(books);
}

async function getDetailClient(req, res) {
    const book = await bookService.getClientBookDetail(req.params.id, 4, { branchId: req.query.branchId });
    res.json(book);
}

async function getByIsbn(req, res) {
    const result = await bookService.lookupBookByIsbn(req.params.isbn);
    res.json(result);
}

async function getAllAdmin(req, res) {
    const result = await bookService.getAdminBooks(req.query);
    res.json(result);
}

module.exports = {
    bookSnapshot,
    create,
    update,
    changeStatus,
    getById,
    getAllClient,
    semanticSearch,
    getDetailClient,
    getByIsbn,
    getAllAdmin,
};
