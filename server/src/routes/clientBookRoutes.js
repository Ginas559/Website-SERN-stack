const express = require("express");
const { query, param } = require("express-validator");
const controller = require("../controllers/bookController");
const validate = require("../middleware/validateMiddleware");
const { MAX_INT32 } = require("../constants/sqlFragments");

const router = express.Router();

router.get(
    "/",
    [
        query("page").optional().isInt({ min: 1, max: MAX_INT32 }).withMessage("Số trang phải là số nguyên dương lớn hơn hoặc bằng 1."),
        query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Số lượng mỗi trang phải từ 1 đến 100."),
        query("search").optional().isString().trim().isLength({ max: 255 }).withMessage("Từ khóa tìm kiếm không được vượt quá 255 ký tự."),
        query("categoryId").optional().isInt({ min: 1, max: MAX_INT32 }).withMessage("ID thể loại phải là số nguyên dương."),
        query("minPrice").optional().isInt({ min: 0, max: MAX_INT32 }).withMessage("Giá tối thiểu phải là số nguyên không âm."),
        query("maxPrice").optional().isInt({ min: 0, max: MAX_INT32 }).withMessage("Giá tối đa phải là số nguyên không âm."),
        query("sort").optional().isIn(["newest", "oldest", "price_asc", "price_desc", "discount"]).withMessage("Kiểu sắp xếp không hợp lệ."),
        query("branchId").optional().isInt({ min: 1, max: MAX_INT32 }).withMessage("Mã chi nhánh không hợp lệ."),
    ],
    validate,
    controller.getAllClient
);

router.get(
    "/isbn/:isbn",
    [
        param("isbn")
            .isString()
            .trim()
            .isLength({ min: 13, max: 17 })
            .matches(/^[0-9 -]+$/)
            .withMessage("ISBN-13 không hợp lệ."),
    ],
    validate,
    controller.getByIsbn
);

router.get(
    "/:id",
    [
        param("id").isInt({ min: 1, max: MAX_INT32 }).withMessage("ID sách không hợp lệ."),
        query("branchId").optional().isInt({ min: 1, max: MAX_INT32 }).withMessage("Mã chi nhánh không hợp lệ."),
    ],
    validate,
    controller.getDetailClient
);

module.exports = router;
