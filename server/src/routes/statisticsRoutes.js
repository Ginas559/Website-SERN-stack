const express = require("express");
const { query } = require("express-validator");
const controller = require("../controllers/statisticsController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { attachStaffBranchScope } = require("../middleware/branchScopeMiddleware");

const router = express.Router();

router.use(protect);

const chartQueryValidators = [
    query("timeRange")
        .optional()
        .isString()
        .withMessage("Tham số timeRange phải là chuỗi.")
        .bail()
        .isIn(["7days", "14days", "30days", "thisMonth", "6months", "12months"])
        .withMessage("Khoảng thời gian phải là 7days, 14days, 30days, thisMonth, 6months hoặc 12months.")
        .bail(),
    query("groupBy")
        .optional()
        .isString()
        .withMessage("Tham số groupBy phải là chuỗi.")
        .bail()
        .isIn(["day", "month"])
        .withMessage("Nhóm thời gian phải là day hoặc month.")
        .bail(),
    query("startDate")
        .optional()
        .isString()
        .withMessage("startDate phải là chuỗi ngày.")
        .bail()
        .isISO8601()
        .withMessage("startDate phải theo định dạng ngày ISO8601 (YYYY-MM-DD).")
        .bail(),
    query("endDate")
        .optional()
        .isString()
        .withMessage("endDate phải là chuỗi ngày.")
        .bail()
        .isISO8601()
        .withMessage("endDate phải theo định dạng ngày ISO8601 (YYYY-MM-DD).")
        .bail()
];

router.get(
    "/overview",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [query("branchId").optional().isInt({ min: 1 }).withMessage("Mã chi nhánh không hợp lệ.").toInt()],
    validate,
    controller.getOverview
);

router.get("/revenue-orders", restrictTo("Admin", "Manager"), attachStaffBranchScope, chartQueryValidators, validate, controller.getRevenueChart);

router.get(
    "/top-books",
    restrictTo("Admin"),
    [
        query("limit")
            .optional()
            .isInt({ min: 1, max: 50 })
            .withMessage("Số lượng limit phải là số nguyên từ 1 đến 50.")
            .bail()
            .toInt()
    ],
    validate,
    controller.getTopBooks
);

router.get("/categories", restrictTo("Admin"), controller.getCategoryDistribution);

router.get("/promotions", restrictTo("Admin"), chartQueryValidators, validate, controller.getPromotionAnalytics);

router.get(
    "/reviews",
    restrictTo("Admin"),
    [
        query("limit")
            .optional()
            .isInt({ min: 1, max: 20 })
            .withMessage("Số lượng limit phải là số nguyên từ 1 đến 20.")
            .bail()
            .toInt()
    ],
    validate,
    controller.getReviewAnalytics
);

router.get(
    "/summary",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        ...chartQueryValidators,
        query("branchId").optional().isInt({ min: 1, max: 2147483647 }).withMessage("Mã chi nhánh không hợp lệ.").toInt()
    ],
    validate,
    controller.getDashboardSummary
);

module.exports = router;

