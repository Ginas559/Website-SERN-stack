const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/discountController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { optionalBody, pageQuery, limitQuery, searchQuery, isDeleteQuery } = require("./validators/common");

const router = express.Router();

router.use(protect, restrictTo("Admin"));

const discountIdParam = () => param("id")
    .isInt({ min: 1 })
    .withMessage("ID khuyến mãi không hợp lệ.")
    .bail()
    .toInt();

const codeField = (optional) => optionalBody("code", optional)
    .isString()
    .withMessage("Mã khuyến mãi phải là chuỗi.")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Mã khuyến mãi không được để trống.")
    .isLength({ max: 50 })
    .withMessage("Mã khuyến mãi không được vượt quá 50 ký tự.");

const promotionScopeField = () => body("promotion_scope")
    .optional()
    .isIn(["ORDER", "SHIPPING"])
    .withMessage("Phạm vi khuyến mãi phải là ORDER hoặc SHIPPING.")
    .bail();

const discountTypeField = (optional) => optionalBody("discount_type", optional)
    .isIn(["PERCENT", "FIXED"])
    .withMessage("Loại khuyến mãi phải là PERCENT hoặc FIXED.")
    .bail();

const maxDiscountValueField = () => body("maxDiscountValue")
    .optional({ values: "null" })
    .isNumeric()
    .withMessage("Giá trị giảm tối đa phải là số.")
    .bail()
    .custom((val) => Number(val) >= 0)
    .withMessage("Giá trị giảm tối đa không được âm.");

const minimumOrderValueField = () => body("minimumOrderValue")
    .optional({ values: "null" })
    .isNumeric()
    .withMessage("Đơn hàng tối thiểu phải là số.")
    .bail()
    .custom((val) => Number(val) >= 0)
    .withMessage("Đơn hàng tối thiểu không được âm.");

const quantityField = () => body("quantity")
    .optional({ values: "null" })
    .isInt({ min: 1 })
    .withMessage("Số lượng phát hành phải là số nguyên lớn hơn 0.");

const descriptionField = () => body("description")
    .optional({ values: "null" })
    .isString()
    .withMessage("Mô tả phải là chuỗi.")
    .bail()
    .trim()
    .isLength({ max: 255 })
    .withMessage("Mô tả không được vượt quá 255 ký tự.");

const startDateField = () => body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("Ngày bắt đầu không đúng định dạng ngày tháng.");

const expiredAtField = () => body("expiredAt")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("Ngày kết thúc không đúng định dạng ngày tháng.");

router.get(
    "/",
    [
        pageQuery(),
        limitQuery(),
        searchQuery(),
        query("status")
            .optional()
            .isIn(["all", "active", "expired", "exhausted"])
            .withMessage("Trạng thái lọc không hợp lệ.")
            .bail(),
        isDeleteQuery()
    ],
    validate,
    controller.adminGetAll
);

router.get(
    "/:id",
    [
        discountIdParam()
    ],
    validate,
    controller.adminGetById
);

router.post(
    "/",
    [
        codeField(),
        promotionScopeField(),
        discountTypeField(),
        body("value")
            .isNumeric()
            .withMessage("Giá trị khuyến mãi phải là số.")
            .bail()
            .custom((val, { req }) => {
                const num = Number(val);
                if (num <= 0) throw new Error("Giá trị khuyến mãi phải lớn hơn 0.");
                if (req.body.discount_type === "PERCENT" && num > 100) {
                    throw new Error("Phần trăm giảm giá không được vượt quá 100%.");
                }
                return true;
            }),
        maxDiscountValueField(),
        minimumOrderValueField(),
        quantityField(),
        descriptionField(),
        startDateField(),
        expiredAtField()
    ],
    validate,
    controller.adminCreate
);

router.put(
    "/:id",
    [
        discountIdParam(),
        codeField(true),
        promotionScopeField(),
        discountTypeField(true),
        body("value")
            .optional()
            .isNumeric()
            .withMessage("Giá trị khuyến mãi phải là số.")
            .bail()
            .custom((val) => Number(val) > 0)
            .withMessage("Giá trị khuyến mãi phải lớn hơn 0."),
        maxDiscountValueField(),
        minimumOrderValueField(),
        quantityField(),
        descriptionField(),
        startDateField(),
        expiredAtField()
    ],
    validate,
    controller.adminUpdate
);

router.patch(
    "/:id/status",
    [
        discountIdParam(),
        body("isDelete")
            .isBoolean()
            .withMessage("Cờ trạng thái xóa phải là giá trị boolean (true/false).")
    ],
    validate,
    controller.adminChangeStatus
);

module.exports = router;

