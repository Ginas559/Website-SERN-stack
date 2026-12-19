const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/userController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { attachStaffBranchScope } = require("../middleware/branchScopeMiddleware");

const router = express.Router();

router.use(protect);

router.get(
    "/",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        query("page")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Trang phải là số nguyên lớn hơn 0.")
            .bail()
            .toInt(),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số lượng mỗi trang phải từ 1 đến 100.")
            .bail()
            .toInt(),
        query("search")
            .optional()
            .isString()
            .withMessage("Từ khóa tìm kiếm phải là chuỗi.")
            .bail()
            .trim(),
        query("isDelete")
            .optional()
            .isIn(["0", "1", 0, 1])
            .withMessage("Cờ trạng thái xóa phải là 0 hoặc 1.")
            .bail()
            .toInt(),
        query("role")
            .optional()
            .isIn(["Customer", "Admin", "Manager", "Employee", "Shipper", "customer", "admin", "manager", "employee", "shipper"])
            .withMessage("Vai trò người dùng không hợp lệ.")
            .bail(),
        query("branchId")
            .optional()
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("ID chi nhánh không hợp lệ.")
            .bail()
            .toInt(),
        query("isVerified")
            .optional()
            .isIn(["0", "1", 0, 1])
            .withMessage("Cờ xác thực phải là 0 hoặc 1.")
            .bail()
            .toInt(),
        query("isVip")
            .optional()
            .isIn(["0", "1", 0, 1])
            .withMessage("Cờ VIP phải là 0 hoặc 1.")
            .bail()
            .toInt(),
        query("sortBy")
            .optional()
            .isIn(["createdAt", "updatedAt", "username", "email", "full_name", "phone_number"])
            .withMessage("Trường sắp xếp không hợp lệ.")
            .bail(),
        query("sortOrder")
            .optional()
            .isIn(["ASC", "DESC", "asc", "desc"])
            .withMessage("Thứ tự sắp xếp phải là ASC hoặc DESC.")
            .bail()
    ],
    validate,
    controller.adminGetAll
);

router.post(
    "/staff",
    restrictTo("Admin"),
    [
        body("fullName")
            .isString()
            .withMessage("Họ tên phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ min: 2, max: 255 })
            .withMessage("Họ tên không hợp lệ."),
        body("email")
            .isString()
            .withMessage("Email phải là chuỗi.")
            .bail()
            .trim()
            .isEmail()
            .withMessage("Email không hợp lệ.")
            .bail()
            .isLength({ max: 255 })
            .withMessage("Email không hợp lệ."),
        body("phone")
            .isString()
            .withMessage("Số điện thoại phải là chuỗi.")
            .bail()
            .trim()
            .matches(/^\+?[0-9\s().-]{8,20}$/)
            .withMessage("Số điện thoại không hợp lệ."),
        body("address")
            .isString()
            .withMessage("Địa chỉ phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ min: 2, max: 255 })
            .withMessage("Địa chỉ không hợp lệ."),
        body("cccd")
            .isString()
            .withMessage("CCCD không hợp lệ.")
            .bail()
            .matches(/^[0-9]{12}$/)
            .withMessage("CCCD phải gồm đúng 12 chữ số."),
        body("password")
            .isString()
            .withMessage("Mật khẩu phải là chuỗi.")
            .bail()
            .custom((password) => Buffer.byteLength(password, "utf8") <= 72)
            .withMessage("Mật khẩu không được vượt quá 72 byte UTF-8.")
            .bail()
            .isLength({ min: 8 })
            .withMessage("Mật khẩu phải có ít nhất 8 ký tự.")
            .bail()
            .matches(/[A-Z]/)
            .withMessage("Mật khẩu phải có ít nhất một chữ hoa.")
            .bail()
            .matches(/[a-z]/)
            .withMessage("Mật khẩu phải có ít nhất một chữ thường.")
            .bail()
            .matches(/[0-9]/)
            .withMessage("Mật khẩu phải có ít nhất một chữ số."),
        body("role")
            .isString()
            .withMessage("Vai trò phải là chuỗi.")
            .bail()
            .isIn(["Shipper", "Manager", "Employee"])
            .withMessage("Chỉ được tạo tài khoản Shipper, Manager hoặc Employee."),
        body("branchId")
            .custom((value) => {
                const isIntegerValue = typeof value === "number"
                    ? Number.isSafeInteger(value)
                    : typeof value === "string" && /^\d+$/.test(value);
                const branchId = Number(value);
                return isIntegerValue && branchId > 0 && branchId <= 2147483647;
            })
            .withMessage("ID chi nhánh không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.adminCreateStaff
);

router.patch(
    "/staff/:id/branch",
    restrictTo("Admin"),
    [
        param("id").isUUID().withMessage("ID nhân viên không hợp lệ."),
        body("branchId").isInt({ min: 1, max: 2147483647 }).withMessage("ID chi nhánh đích không hợp lệ.").toInt(),
        body("reason").isString().trim().isLength({ min: 1, max: 1000 }).withMessage("Lý do điều chuyển không được để trống và tối đa 1000 ký tự."),
        body("sourceReplacementManagerId").optional({ nullable: true }).isUUID().withMessage("Manager thay thế tại chi nhánh nguồn không hợp lệ."),
        body("destinationManagerId").optional({ nullable: true }).isUUID().withMessage("Manager thay thế tại chi nhánh đích không hợp lệ.")
    ],
    validate,
    controller.adminTransferStaff
);

router.patch(
    "/staff/:id/role",
    restrictTo("Admin"),
    [
        param("id").isUUID().withMessage("ID nhân viên không hợp lệ."),
        body("role").isIn(["Manager", "Employee", "Shipper"]).withMessage("Vai trò nhân viên không hợp lệ."),
        body("replacementManagerId").optional({ nullable: true }).isUUID().withMessage("Manager thay thế không hợp lệ."),
        body("reason").isString().trim().isLength({ min: 1, max: 1000 }).withMessage("Lý do đổi vai trò không được để trống và tối đa 1000 ký tự.")
    ],
    validate,
    controller.adminChangeStaffRole
);

router.get(
    "/:id",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        param("id")
            .isUUID()
            .withMessage("ID người dùng không hợp lệ (phải là UUID).")
            .bail()
    ],
    validate,
    controller.adminGetById
);

router.patch(
    "/:id/status",
    restrictTo("Admin"),
    [
        param("id")
            .isUUID()
            .withMessage("ID người dùng không hợp lệ (phải là UUID).")
            .bail(),
        body("isDelete")
            .isIn([0, 1, "0", "1"])
            .withMessage("Trạng thái isDelete phải là 0 hoặc 1.")
            .bail()
            .toInt(),
        body("blockReason")
            .optional({ nullable: true })
            .isString()
            .withMessage("Lý do chặn phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Lý do chặn không được vượt quá 255 ký tự.")
            .bail()
    ],
    validate,
    controller.adminChangeStatus
);

router.patch(
    "/:id/block",
    restrictTo("Admin"),
    [
        param("id")
            .isUUID()
            .withMessage("ID người dùng không hợp lệ (phải là UUID).")
            .bail(),
        body("blockReason")
            .optional({ nullable: true })
            .isString()
            .withMessage("Lý do chặn phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Lý do chặn không được vượt quá 255 ký tự.")
            .bail(),
        body("reason")
            .optional({ nullable: true })
            .isString()
            .withMessage("Lý do chặn phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Lý do chặn không được vượt quá 255 ký tự.")
            .bail()
    ],
    validate,
    controller.adminBlockUser
);

router.patch(
    "/:id/restore",
    restrictTo("Admin"),
    [
        param("id")
            .isUUID()
            .withMessage("ID người dùng không hợp lệ (phải là UUID).")
            .bail()
    ],
    validate,
    controller.adminRestoreUser
);

module.exports = router;

