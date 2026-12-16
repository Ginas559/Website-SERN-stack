const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/reviewController");
const validate = require("../middleware/validateMiddleware");
const { protect, optionalAuth, restrictTo } = require("../middleware/authMiddleware");
const { MAX_INT32 } = require("../constants/sqlFragments");
const { pageQuery, limitQuery, searchQuery } = require("./validators/common");

const MAX_PAGE = 1000000;

const router = express.Router();

const bookIdParam = () => param("bookId")
    .isInt({ min: 1, max: MAX_INT32 })
    .withMessage("ID sách phải là số nguyên dương.")
    .bail()
    .toInt();

const reviewIdParam = () => param("id")
    .isInt({ min: 1, max: MAX_INT32 })
    .withMessage("ID đánh giá phải là số nguyên dương.")
    .bail()
    .toInt();

const typeQuery = () => query("type")
    .optional()
    .isIn(["all", "reviews", "discussions"])
    .withMessage("Loại bài viết phải là all, reviews hoặc discussions.")
    .bail();

const rateField = () => body("rate")
    .optional({ nullable: true })
    .isInt({ min: 1, max: 5 })
    .withMessage("Số sao đánh giá phải từ 1 đến 5.")
    .bail()
    .toInt();

const valueField = () => body("value")
    .optional({ nullable: true })
    .isString()
    .withMessage("Nội dung nhận xét phải là chuỗi ký tự.")
    .bail()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Nội dung nhận xét không được vượt quá 1000 ký tự.");

router.get("/reviews/my-reviewed-books", protect, controller.getMyReviewedBookIds);

router.get(
    "/books/:bookId/reviews",
    optionalAuth,
    [
        bookIdParam(),
        pageQuery({ max: MAX_PAGE }),
        limitQuery({ max: 50, message: "Số lượng mỗi trang phải từ 1 đến 50." }),
        typeQuery(),
        query("rate")
            .optional()
            .isInt({ min: 1, max: 5 })
            .withMessage("Số sao đánh giá phải là số nguyên từ 1 đến 5.")
            .bail()
            .toInt()
    ],
    validate,
    controller.getBookReviews
);

router.post(
    "/books/:bookId/reviews",
    protect,
    [
        bookIdParam(),
        body("parentId")
            .optional({ nullable: true })
            .isInt({ min: 1, max: MAX_INT32 })
            .withMessage("ID bình luận gốc phải là số nguyên dương.")
            .bail()
            .toInt(),
        rateField(),
        valueField()
    ],
    validate,
    controller.createReview
);

router.put(
    "/reviews/:id",
    protect,
    [
        reviewIdParam(),
        rateField(),
        valueField()
    ],
    validate,
    controller.updateReview
);

router.delete(
    "/reviews/:id",
    protect,
    [
        reviewIdParam()
    ],
    validate,
    controller.deleteReview
);

router.get(
    "/admin/reviews",
    protect,
    restrictTo("Admin"),
    [
        pageQuery({ max: MAX_PAGE }),
        limitQuery(),
        query("bookId")
            .optional()
            .isInt({ min: 1, max: MAX_INT32 })
            .withMessage("ID sách phải là số nguyên dương.")
            .bail()
            .toInt(),
        query("rate")
            .optional()
            .custom((val) => {
                if (val === "discussion" || (Number.isInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 5)) {
                    return true;
                }
                throw new Error("Số sao lọc phải từ 1 đến 5 hoặc discussion.");
            })
            .bail(),
        typeQuery(),
        query("isDelete")
            .optional()
            .isIn(["0", "1", 0, 1])
            .withMessage("Trạng thái xóa phải là 0 hoặc 1.")
            .bail()
            .toInt(),
        searchQuery()
    ],
    validate,
    controller.adminGetReviews
);

router.patch(
    "/admin/reviews/:id/status",
    protect,
    restrictTo("Admin"),
    [
        reviewIdParam(),
        body("isDelete")
            .notEmpty()
            .withMessage("Trạng thái isDelete không được để trống.")
            .bail()
            .isIn([0, 1, "0", "1"])
            .withMessage("Trạng thái isDelete phải là 0 hoặc 1.")
            .bail()
            .toInt()
    ],
    validate,
    controller.adminChangeStatus
);

module.exports = router;
