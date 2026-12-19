const express = require("express");
const { body, param } = require("express-validator");
const controller = require("../controllers/branchController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { attachStaffBranchScope } = require("../middleware/branchScopeMiddleware");

const idParamValidation = [
    param("id")
        .isInt({ min: 1 })
        .withMessage("Mã chi nhánh không hợp lệ.")
        .bail()
        .toInt()
];

const publicRouter = express.Router();
publicRouter.get("/", controller.getPublicAll);
publicRouter.get("/:id", idParamValidation, validate, controller.getPublicById);

const adminRouter = express.Router();
adminRouter.use(protect);

adminRouter.get("/", restrictTo("Admin", "Manager", "Employee"), attachStaffBranchScope, controller.adminGetAll);
adminRouter.get("/:id", restrictTo("Admin", "Manager", "Employee"), attachStaffBranchScope, idParamValidation, validate, controller.adminGetById);

adminRouter.post(
    "/",
    restrictTo("Admin"),
    [
        body("code")
            .trim()
            .notEmpty()
            .withMessage("Vui lòng nhập mã chi nhánh.")
            .bail()
            .matches(/^[A-Za-z0-9_-]{2,20}$/)
            .withMessage("Mã chi nhánh chỉ được gồm chữ cái, số, dấu gạch ngang hoặc gạch dưới (2-20 ký tự).")
            .bail(),
        body("name")
            .trim()
            .notEmpty()
            .withMessage("Vui lòng nhập tên chi nhánh.")
            .bail()
            .isLength({ max: 255 })
            .withMessage("Tên chi nhánh không được vượt quá 255 ký tự.")
            .bail(),
        body("address")
            .trim()
            .notEmpty()
            .withMessage("Vui lòng nhập địa chỉ chi nhánh.")
            .bail()
            .isLength({ max: 500 })
            .withMessage("Địa chỉ chi nhánh không được vượt quá 500 ký tự.")
            .bail(),
        body("districtId")
            .exists({ checkFalsy: false })
            .withMessage("Vui lòng chọn quận/huyện cho chi nhánh.")
            .bail()
            .isInt({ min: 1 })
            .withMessage("Mã quận/huyện không hợp lệ.")
            .bail()
            .toInt(),
        body("provinceId")
            .optional({ nullable: true })
            .isInt({ min: 1 })
            .withMessage("Mã tỉnh/thành không hợp lệ.")
            .bail()
            .toInt(),
        body("phone")
            .optional({ nullable: true })
            .trim()
            .isLength({ max: 20 })
            .withMessage("Số điện thoại không được vượt quá 20 ký tự.")
            .bail(),
        body("isActive")
            .optional()
            .isBoolean()
            .withMessage("Trạng thái hoạt động không hợp lệ.")
            .bail()
            .toBoolean()
    ],
    validate,
    controller.adminCreate
);

adminRouter.put(
    "/:id",
    restrictTo("Admin"),
    [
        ...idParamValidation,
        body("code")
            .optional()
            .trim()
            .notEmpty()
            .withMessage("Mã chi nhánh không được để trống.")
            .bail()
            .matches(/^[A-Za-z0-9_-]{2,20}$/)
            .withMessage("Mã chi nhánh chỉ được gồm chữ cái, số, dấu gạch ngang hoặc gạch dưới (2-20 ký tự).")
            .bail(),
        body("name")
            .optional()
            .trim()
            .notEmpty()
            .withMessage("Tên chi nhánh không được để trống.")
            .bail()
            .isLength({ max: 255 })
            .withMessage("Tên chi nhánh không được vượt quá 255 ký tự.")
            .bail(),
        body("address")
            .optional()
            .trim()
            .notEmpty()
            .withMessage("Địa chỉ chi nhánh không được để trống.")
            .bail()
            .isLength({ max: 500 })
            .withMessage("Địa chỉ chi nhánh không được vượt quá 500 ký tự.")
            .bail(),
        body("districtId")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Mã quận/huyện không hợp lệ.")
            .bail()
            .toInt(),
        body("provinceId")
            .optional({ nullable: true })
            .isInt({ min: 1 })
            .withMessage("Mã tỉnh/thành không hợp lệ.")
            .bail()
            .toInt(),
        body("phone")
            .optional({ nullable: true })
            .trim()
            .isLength({ max: 20 })
            .withMessage("Số điện thoại không được vượt quá 20 ký tự.")
            .bail(),
        body("isActive")
            .optional()
            .isBoolean()
            .withMessage("Trạng thái hoạt động không hợp lệ.")
            .bail()
            .toBoolean()
    ],
    validate,
    controller.adminUpdate
);

adminRouter.delete("/:id", restrictTo("Admin"), idParamValidation, validate, controller.adminDelete);

adminRouter.get("/:id/inventory", restrictTo("Admin", "Manager", "Employee"), attachStaffBranchScope, idParamValidation, validate, controller.adminGetInventory);

adminRouter.put(
    "/:id/inventory/:bookId",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        ...idParamValidation,
        param("bookId")
            .isInt({ min: 1 })
            .withMessage("ID sách không hợp lệ.")
            .bail()
            .toInt(),
        body("quantity")
            .exists({ checkFalsy: false })
            .withMessage("Vui lòng nhập số lượng tồn kho.")
            .bail()
            .isInt({ min: 0 })
            .withMessage("Số lượng tồn kho phải là số nguyên không âm.")
            .bail()
            .toInt()
    ],
    validate,
    controller.adminUpdateInventoryItem
);

module.exports = {
    publicRouter,
    adminRouter
};
