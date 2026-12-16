const express = require("express");
const { body, param } = require("express-validator");
const controller = require("../controllers/categoryController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { optionalBody } = require("./validators/common");

const router = express.Router();

router.use(protect, restrictTo("Admin"));

const categoryIdParam = () => param("id").isInt({ min: 1 }).withMessage("ID thể loại không hợp lệ.");

const nameField = (optional) => optionalBody("name", optional)
    .isString()
    .withMessage("Tên thể loại phải là chuỗi.")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Tên thể loại không được để trống.")
    .isLength({ max: 255 })
    .withMessage("Tên thể loại không được vượt quá 255 ký tự.");

const descriptionField = () => body("description")
    .optional({ values: "null" })
    .isString()
    .withMessage("Mô tả thể loại phải là chuỗi.")
    .bail()
    .trim();

const imageField = () => body("image")
    .optional({ values: "null" })
    .isString()
    .withMessage("Ảnh thể loại phải là chuỗi.")
    .bail()
    .trim()
    .isLength({ max: 255 })
    .withMessage("Ảnh thể loại không được vượt quá 255 ký tự.");

router.get("/", controller.getAll);

router.get(
    "/:id",
    [
        categoryIdParam(),
    ],
    validate,
    controller.getById
);

router.post(
    "/",
    [
        nameField(),
        descriptionField(),
        imageField(),
    ],
    validate,
    controller.create
);

router.put(
    "/:id",
    [
        categoryIdParam(),
        nameField(true),
        descriptionField(),
        imageField(),
    ],
    validate,
    controller.update
);

router.patch(
    "/:id/status",
    [
        categoryIdParam(),
        body("isDelete").isIn([0, 1]).withMessage("Trạng thái isDelete phải là 0 hoặc 1."),
    ],
    validate,
    controller.changeStatus
);

module.exports = router;
