const express = require("express");
const { query } = require("express-validator");
const controller = require("../controllers/auditLogController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect, restrictTo("Admin"));

router.get(
    "/",
    [
        query("page").optional().isInt({ min: 1 }).withMessage("Trang phải là số nguyên lớn hơn 0.").bail().toInt(),
        query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Số lượng mỗi trang phải từ 1 đến 100.").bail().toInt(),
        query("actorUserId").optional().isUUID().withMessage("ID quản trị viên không hợp lệ."),
        query("action").optional().isString().trim().isLength({ max: 80 }).withMessage("Hành động không hợp lệ."),
        query("entityType").optional().isString().trim().isLength({ max: 80 }).withMessage("Loại đối tượng không hợp lệ."),
        query("entityId").optional().isString().trim().isLength({ max: 100 }).withMessage("ID đối tượng không hợp lệ."),
        query("from").optional().isISO8601().withMessage("Ngày bắt đầu không hợp lệ."),
        query("to").optional().isISO8601().withMessage("Ngày kết thúc không hợp lệ."),
    ],
    validate,
    controller.getAll
);

module.exports = router;
