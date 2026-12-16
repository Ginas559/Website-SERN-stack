const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/bookController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { optionalBody } = require("./validators/common");

const router = express.Router();

router.use(protect, restrictTo("Admin"));

const bookIdParam = () => param("id")
    .isInt({ min: 1 })
    .withMessage("ID sách không hợp lệ.");

const titleField = (optional) => optionalBody("title", optional)
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Tiêu đề sách không được để trống.")
    .isLength({ max: 255 })
    .withMessage("Tiêu đề sách không được vượt quá 255 ký tự.");

const authorField = (optional) => optionalBody("author", optional)
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Tên tác giả không được để trống.")
    .isLength({ max: 255 })
    .withMessage("Tên tác giả không được vượt quá 255 ký tự.");

const isbnField = (optional) => optionalBody("isbn", optional)
    .isString()
    .trim()
    .notEmpty()
    .isLength({ max: 17 })
    .withMessage("ISBN-13 không hợp lệ.");

const publisherField = (optional) => optionalBody("publisher", optional)
    .isString()
    .trim()
    .notEmpty()
    .isLength({ max: 255 })
    .withMessage("Nhà xuất bản không được để trống.");

const publicationYearField = () => body("publication_year")
    .optional({ values: "null" })
    .isInt({ min: 1000, max: 2100 })
    .withMessage("Năm xuất bản phải từ 1000 đến 2100.");

const editionField = () => body("edition")
    .optional({ values: "null" })
    .isString()
    .trim()
    .isLength({ max: 100 })
    .withMessage("Phiên bản sách không được vượt quá 100 ký tự.");

const priceField = (optional) => optionalBody("price", optional)
    .isInt({ min: 1 })
    .withMessage("Giá bán sách phải lớn hơn 0.");

const quantityField = () => body("quantity")
    .optional()
    .isInt({ min: 0 })
    .withMessage("Số lượng tồn kho không được nhỏ hơn 0.");

const discountField = () => body("discount")
    .optional()
    .isInt({ min: 0, max: 100 })
    .withMessage("Tỉ lệ giảm giá phải từ 0% đến 100%.");

const purchasePriceField = () => body("purchase_price")
    .optional()
    .isInt({ min: 0 })
    .withMessage("Giá nhập kho không được nhỏ hơn 0.");

const descriptionField = () => body("description")
    .optional({ values: "null" })
    .isString()
    .isLength({ max: 4000 })
    .withMessage("Mô tả sách không hợp lệ.");

const imageField = () => body("image")
    .optional({ values: "null" })
    .isString()
    .isLength({ max: 255 })
    .withMessage("Ảnh sách không hợp lệ.");

const publicationDateField = () => body("publication_date")
    .optional({ values: "null" })
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage("Ngày xuất bản không hợp lệ.");

const categoryIdsField = () => body("categoryIds")
    .optional()
    .isArray()
    .withMessage("Danh sách thể loại phải là mảng ID.");

const categoryIdItemField = () => body("categoryIds.*")
    .isInt({ min: 1 })
    .withMessage("Mỗi ID thể loại phải là số nguyên dương.");

router.get(
    "/",
    [
        query("page")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Số trang phải là số nguyên dương lớn hơn hoặc bằng 1."),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số lượng mỗi trang phải từ 1 đến 100."),
        query("search")
            .optional()
            .isString()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Từ khóa tìm kiếm không được vượt quá 255 ký tự."),
        query("categoryId")
            .optional()
            .isInt({ min: 1 })
            .withMessage("ID thể loại phải là số nguyên dương."),
        query("minPrice")
            .optional()
            .isInt({ min: 0 })
            .withMessage("Giá tối thiểu phải là số nguyên không âm."),
        query("maxPrice")
            .optional()
            .isInt({ min: 0 })
            .withMessage("Giá tối đa phải là số nguyên không âm."),
        query("sort")
            .optional()
            .isIn(["newest", "oldest", "price_asc", "price_desc", "discount"])
            .withMessage("Kiểu sắp xếp không hợp lệ."),
        query("isDelete")
            .optional()
            .isIn([0, 1])
            .withMessage("Trạng thái isDelete phải là 0 hoặc 1."),
    ],
    validate,
    controller.getAllAdmin
);

router.post(
    "/",
    [
        titleField(),
        authorField(),
        isbnField(),
        publisherField(),
        publicationYearField(),
        editionField(),
        priceField(),
        quantityField(),
        discountField(),
        purchasePriceField(),
        descriptionField(),
        imageField(),
        publicationDateField(),
        categoryIdsField(),
        categoryIdItemField(),
    ],
    validate,
    controller.create
);

router.get(
    "/:id",
    [
        bookIdParam(),
    ],
    validate,
    controller.getById
);

router.put(
    "/:id",
    [
        bookIdParam(),
        titleField(true),
        authorField(true),
        isbnField(true),
        publisherField(true),
        publicationYearField(),
        editionField(),
        priceField(true),
        quantityField(),
        discountField(),
        purchasePriceField(),
        descriptionField(),
        imageField(),
        publicationDateField(),
        categoryIdsField(),
        categoryIdItemField(),
    ],
    validate,
    controller.update
);

router.patch(
    "/:id/status",
    [
        bookIdParam(),
        body("isDelete")
            .isIn([0, 1])
            .withMessage("Trạng thái isDelete phải là 0 hoặc 1."),
    ],
    validate,
    controller.changeStatus
);

module.exports = router;
