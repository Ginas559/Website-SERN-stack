const express = require("express");
const { body, query, param } = require("express-validator");
const controller = require("../controllers/bookController");
const validate = require("../middleware/validateMiddleware");
const { createRateLimiter } = require("../middleware/rateLimitMiddleware");

const router = express.Router();
const MAX_INT32 = 2147483647;

// Mỗi truy vấn ngữ nghĩa đốt một lượt gọi Gemini nên chặn spam theo IP.
const semanticSearchRateLimiter = createRateLimiter({
    name: "semantic-search",
    maxRequests: process.env.SEMANTIC_SEARCH_RATE_LIMIT_MAX || 30,
    windowMs: process.env.SEMANTIC_SEARCH_RATE_LIMIT_WINDOW_MS || 60 * 1000,
});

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

router.post(
    "/semantic-search",
    semanticSearchRateLimiter,
    [
        body().custom((_, { req }) => {
            const allowedFields = new Set([
                "query",
                "topK",
                "categoryId",
                "minPrice",
                "maxPrice",
                "branchId",
            ]);
            if (Object.keys(req.body || {}).some((field) => !allowedFields.has(field))) {
                throw new Error("Request contains unsupported fields.");
            }
            return true;
        }),
        body("query")
            .isString()
            .withMessage("Truy vấn tìm kiếm là bắt buộc.")
            .bail()
            .trim()
            .isLength({ min: 1, max: 2000 })
            .withMessage("Truy vấn phải có từ 1 đến 2000 ký tự."),
        body("topK")
            .optional()
            .isInt({ min: 1, max: 20 })
            .withMessage("topK phải là số nguyên từ 1 đến 20.")
            .toInt(),
        body("categoryId")
            .optional()
            .isInt({ min: 1, max: MAX_INT32 })
            .withMessage("ID thể loại phải là số nguyên dương.")
            .toInt(),
        body("minPrice")
            .optional()
            .isInt({ min: 0, max: MAX_INT32 })
            .withMessage("Giá tối thiểu phải là số nguyên không âm.")
            .toInt(),
        body("maxPrice")
            .optional()
            .isInt({ min: 0, max: MAX_INT32 })
            .withMessage("Giá tối đa phải là số nguyên không âm.")
            .toInt()
            .custom((maxPrice, { req }) => {
                if (
                    req.body.minPrice !== undefined &&
                    maxPrice !== undefined &&
                    Number.isInteger(Number(req.body.minPrice)) &&
                    Number.isInteger(Number(maxPrice)) &&
                    Number(req.body.minPrice) > Number(maxPrice)
                ) {
                    throw new Error("Giá tối thiểu không được lớn hơn giá tối đa.");
                }
                return true;
            }),
        body("branchId")
            .optional()
            .isInt({ min: 1, max: MAX_INT32 })
            .withMessage("Mã chi nhánh không hợp lệ.")
            .toInt(),
    ],
    validate,
    controller.semanticSearch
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
