const express = require("express");
const { body } = require("express-validator");
const controller = require("../controllers/storePolicyController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect, restrictTo("Admin"));

router.get("/", controller.adminGetAllPolicies);
router.get("/shipping", controller.adminGetShippingPolicy);

router.put(
    "/shipping",
    [
        body("freeThreshold")
            .optional()
            .isInt({ min: 0, max: 1000000000 })
            .withMessage("Ngưỡng miễn phí vận chuyển phải là số nguyên từ 0 đến 1.000.000.000đ.")
            .bail()
            .toInt(),
        body("perKmFee")
            .optional()
            .isInt({ min: 1, max: 1000000 })
            .withMessage("Đơn giá vận chuyển mỗi km phải là số nguyên từ 1 đến 1.000.000đ.")
            .bail()
            .toInt(),
        body()
            .custom((_, { req }) => {
                if (req.body.freeThreshold === undefined && req.body.perKmFee === undefined) {
                    throw new Error("Vui lòng nhập ngưỡng miễn phí vận chuyển hoặc đơn giá vận chuyển mỗi km.");
                }
                return true;
            }),
        body("expectedUpdatedAt")
            .optional({ nullable: true })
            .isISO8601()
            .withMessage("Mốc thời gian cập nhật không hợp lệ.")
            .bail()
    ],
    validate,
    controller.adminUpdateShippingPolicy
);

module.exports = router;

