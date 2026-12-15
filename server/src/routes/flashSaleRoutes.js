const express = require("express");
const { body, param } = require("express-validator");
const controller = require("../controllers/flashSaleController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();
router.use(protect, restrictTo("Admin"));

router.get("/", controller.list);
router.post(
    "/",
    [
        body("name").isString().trim().notEmpty().isLength({ max: 120 }).withMessage("Tên Flash Sale không hợp lệ."),
        body("discountPercent").isInt({ min: 1, max: 100 }).withMessage("Mức giảm phải từ 1% đến 100%."),
        body("startsAt").isISO8601().withMessage("Thời điểm bắt đầu không hợp lệ."),
        body("endsAt").isISO8601().withMessage("Thời điểm kết thúc không hợp lệ."),
        body("bookIds").isArray({ min: 1 }).withMessage("Chọn ít nhất một cuốn sách."),
        body("bookIds.*").isInt({ min: 1 }).withMessage("ID sách không hợp lệ."),
    ],
    validate,
    controller.create
);
router.patch(
    "/:id/status",
    [
        param("id").isInt({ min: 1 }).withMessage("ID Flash Sale không hợp lệ."),
        body("isDeleted").isBoolean().withMessage("Trạng thái không hợp lệ."),
    ],
    validate,
    controller.changeStatus
);

module.exports = router;
