const express = require("express");
const { body, query } = require("express-validator");
const controller = require("../controllers/userController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { imageUploadMiddleware } = require("../middleware/imageUploadMiddleware");

const router = express.Router();

router.use(protect);

router.get("/profile", controller.getProfile);
router.get("/status", controller.getAccountStatus);

router.get(
    "/staff",
    restrictTo("Manager"),
    [
        query("page")
            .optional()
            .isInt({ min: 1, max: 2147483647 })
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
            .trim()
            .isLength({ max: 255 })
            .withMessage("Từ khóa tìm kiếm không được vượt quá 255 ký tự.")
    ],
    validate,
    controller.managerGetStaff
);

router.put(
    "/profile",
    imageUploadMiddleware,
    [
        body("fullName")
            .optional({ nullable: true })
            .isString()
            .withMessage("Họ và tên phải là chuỗi ký tự.")
            .bail()
            .trim()
            .isLength({ max: 100 })
            .withMessage("Họ và tên không được vượt quá 100 ký tự.")
            .bail(),
        body("phoneNumber")
            .optional({ nullable: true })
            .isString()
            .withMessage("Số điện thoại phải là chuỗi ký tự.")
            .bail()
            .trim()
            .matches(/(84|0[3|5|7|8|9])+([0-9]{8})\b/)
            .withMessage("Định dạng số điện thoại không hợp lệ.")
            .bail()
            .isLength({ max: 20 })
            .withMessage("Số điện thoại không được vượt quá 20 ký tự.")
            .bail(),
        body("address")
            .optional({ nullable: true })
            .isString()
            .withMessage("Địa chỉ phải là chuỗi ký tự.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Địa chỉ không được vượt quá 255 ký tự.")
            .bail(),
        body("avatar")
            .optional({ nullable: true })
            .isString()
            .withMessage("Ảnh đại diện phải là chuỗi đường dẫn URL.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Đường dẫn ảnh đại diện không được vượt quá 255 ký tự.")
            .bail()
    ],
    validate,
    controller.updateProfile
);

module.exports = router;

