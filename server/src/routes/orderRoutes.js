const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/orderController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { attachStaffBranchScope } = require("../middleware/branchScopeMiddleware");
const { SUPPORTED_PAYMENT_METHODS } = require("../utils/pricing");

const router = express.Router();

router.get("/shipping-rule", controller.getShippingRule);
router.get("/vnpay/return", controller.handleVNPayReturn);
router.get("/vnpay/ipn", controller.handleVNPayIPN);

router.use(protect);

router.get(
    "/staff",
    restrictTo("Employee"),
    [
        query("page").optional().isInt({ min: 1 }).withMessage("Số trang không hợp lệ.").toInt(),
        query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Số lượng mỗi trang không hợp lệ.").toInt(),
        query("status").optional().isInt({ min: 0, max: 4 }).withMessage("Trạng thái đơn hàng không hợp lệ.").toInt()
    ],
    validate,
    controller.getEmployeeOrders
);

router.get(
    "/staff/:id",
    restrictTo("Employee"),
    [param("id").isUUID().withMessage("Mã đơn hàng không hợp lệ.")],
    validate,
    controller.getEmployeeOrderDetails
);

router.patch(
    "/staff/:id/status",
    restrictTo("Employee"),
    [
        param("id").isUUID().withMessage("Mã đơn hàng không hợp lệ."),
        body("status").isInt({ min: 0, max: 4 }).withMessage("Trạng thái đơn hàng phải từ 0 đến 4.").toInt(),
        body("currentStatus").optional().isInt({ min: 0, max: 4 }).withMessage("Trạng thái hiện tại không hợp lệ.").toInt(),
        body("note").optional().isString().trim().isLength({ max: 255 }).withMessage("Ghi chú không được vượt quá 255 ký tự.")
    ],
    validate,
    controller.updateEmployeeOrderStatus
);

router.get(
    "/",
    [
        query("page")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Số trang phải là số nguyên lớn hơn hoặc bằng 1.")
            .bail(),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số bản ghi mỗi trang phải từ 1 đến 100.")
            .bail(),
        query("status")
            .optional()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái đơn hàng không hợp lệ.")
            .bail()
    ],
    validate,
    controller.getUserOrders
);

router.post(
    "/",
    [
        body("branchId")
            .notEmpty()
            .withMessage("Vui lòng chọn chi nhánh xử lý đơn hàng.")
            .bail()
            .isInt({ min: 1 })
            .withMessage("Mã chi nhánh không hợp lệ.")
            .bail()
            .toInt(),
        body("receiverName")
            .trim()
            .notEmpty()
            .withMessage("Họ tên người nhận không được để trống.")
            .bail()
            .isLength({ min: 1, max: 100 })
            .withMessage("Họ tên người nhận không được vượt quá 100 ký tự.")
            .bail(),
        body("fullName")
            .optional()
            .trim()
            .isLength({ min: 1, max: 100 })
            .withMessage("Họ tên người nhận không được vượt quá 100 ký tự.")
            .bail(),
        body("phone")
            .optional()
            .trim()
            .matches(/(84|0[3|5|7|8|9])+([0-9]{8})\b/)
            .withMessage("Số điện thoại không hợp lệ.")
            .bail(),
        body("phoneNumber")
            .optional()
            .trim()
            .matches(/(84|0[3|5|7|8|9])+([0-9]{8})\b/)
            .withMessage("Số điện thoại không hợp lệ.")
            .bail(),
        body("address")
            .notEmpty()
            .withMessage("Địa chỉ nhận hàng không được để trống.")
            .bail()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Địa chỉ không được vượt quá 255 ký tự.")
            .bail(),
        body("paymentMethod")
            .optional()
            .isIn(SUPPORTED_PAYMENT_METHODS)
            .withMessage("Phương thức thanh toán không hợp lệ.")
            .bail(),
        body("selectedBookIds")
            .optional()
            .isArray()
            .withMessage("selectedBookIds phải là một danh sách mảng.")
            .bail(),
        body("items")
            .isArray({ min: 1 })
            .withMessage("Cần có giá xác nhận cho từng sản phẩm.")
            .bail(),
        body("items.*.bookId")
            .isInt({ min: 1 })
            .withMessage("Mã sách xác nhận không hợp lệ.")
            .bail()
            .toInt(),
        body("items.*.quantity")
            .isInt({ min: 1 })
            .withMessage("Số lượng xác nhận không hợp lệ.")
            .bail()
            .toInt(),
        body("items.*.expectedUnitPrice")
            .isInt({ min: 0 })
            .withMessage("Giá xác nhận không hợp lệ.")
            .bail()
            .toInt(),
        body("productCouponCode")
            .optional()
            .isString()
            .withMessage("Mã giảm tiền hàng phải là chuỗi ký tự.")
            .bail()
            .trim()
            .isLength({ max: 50 })
            .withMessage("Mã giảm tiền hàng không được vượt quá 50 ký tự."),
        body("shippingCouponCode")
            .optional()
            .isString()
            .withMessage("Mã hỗ trợ phí ship phải là chuỗi ký tự.")
            .bail()
            .trim()
            .isLength({ max: 50 })
            .withMessage("Mã hỗ trợ phí ship không được vượt quá 50 ký tự."),
        body("couponCode")
            .optional()
            .isString()
            .withMessage("Mã khuyến mãi phải là chuỗi ký tự.")
            .bail()
            .trim()
            .isLength({ max: 50 })
            .withMessage("Mã khuyến mãi không được vượt quá 50 ký tự.")
            .bail(),
        body("setAsDefaultAddress")
            .optional()
            .isBoolean()
            .withMessage("setAsDefaultAddress phải là kiểu boolean.")
            .bail(),
        body("saveAsDefaultAddress")
            .optional()
            .isBoolean()
            .withMessage("saveAsDefaultAddress phải là kiểu boolean.")
            .bail(),
        body("expectedShippingFee")
            .optional({ nullable: true })
            .isInt({ min: 0 })
            .withMessage("Phí vận chuyển dự kiến phải là số nguyên không âm.")
            .bail()
            .toInt(),
        body("toDistrictId")
            .notEmpty()
            .isInt({ min: 1 })
            .withMessage("toDistrictId không hợp lệ.")
            .bail()
            .toInt(),
        body("toWardCode")
            .notEmpty()
            .isString()
            .trim(),
        body("provinceId")
            .notEmpty()
            .isInt({ min: 1 })
            .withMessage("provinceId không hợp lệ.")
            .bail()
            .toInt(),
        body("customerLat")
            .optional({ nullable: true })
            .isFloat({ min: -90, max: 90 })
            .withMessage("Vĩ độ ghim giao hàng không hợp lệ.")
            .bail()
            .toFloat(),
        body("customerLng")
            .optional({ nullable: true })
            .isFloat({ min: -180, max: 180 })
            .withMessage("Kinh độ ghim giao hàng không hợp lệ.")
            .bail()
            .toFloat(),
    ],
    validate,
    controller.createOrder
);

router.get(
    "/admin",
    restrictTo("Admin", "Manager", "Employee"),
    attachStaffBranchScope,
    [
        query("page")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Số trang phải là số nguyên lớn hơn hoặc bằng 1.")
            .bail(),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số bản ghi mỗi trang phải từ 1 đến 100.")
            .bail(),
        query("search")
            .optional()
            .trim()
            .isLength({ max: 100 })
            .withMessage("Từ khóa tìm kiếm không được vượt quá 100 ký tự.")
            .bail(),
        query("status")
            .optional()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái đơn hàng không hợp lệ.")
            .bail(),
        query("paymentMethod")
            .optional()
            .isIn(SUPPORTED_PAYMENT_METHODS)
            .withMessage("Phương thức thanh toán không hợp lệ.")
            .bail(),
        query("deliveryType")
            .optional()
            .isIn(["INTERNAL", "GHN"])
            .withMessage("Loại giao hàng không hợp lệ.")
            .bail(),
        query("branchId")
            .optional()
            .isInt({ min: 1 })
            .withMessage("Mã chi nhánh không hợp lệ.")
            .bail()
            .toInt(),
        query("sortBy")
            .optional()
            .isIn(["createdAt", "total", "total_quantity", "status", "customer_name", "id"])
            .withMessage("Trường sắp xếp không hợp lệ.")
            .bail(),
        query("sortOrder")
            .optional()
            .isIn(["ASC", "DESC", "asc", "desc"])
            .withMessage("Chiều sắp xếp không hợp lệ.")
            .bail(),
        query("fromDate")
            .optional()
            .isISO8601()
            .withMessage("Ngày bắt đầu không đúng định dạng.")
            .bail(),
        query("toDate")
            .optional()
            .isISO8601()
            .withMessage("Ngày kết thúc không đúng định dạng.")
            .bail()
    ],
    validate,
    controller.getAllOrdersForAdmin
);

router.post(
    "/admin/:id/assignment",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("shipperId")
            .notEmpty()
            .isUUID()
            .withMessage("ID shipper không hợp lệ (phải là UUID).")
            .bail(),
        body("note")
            .optional({ nullable: true })
            .isString()
            .withMessage("Ghi chú phân công phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ max: 1000 })
            .withMessage("Ghi chú phân công không được vượt quá 1000 ký tự.")
            .bail()
    ],
    validate,
    controller.assignOrderToShipper
);

router.post(
    "/admin/:id/assign-shipper",
    restrictTo("Admin", "Manager"),
    attachStaffBranchScope,
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("shipperId")
            .notEmpty()
            .isUUID()
            .withMessage("ID shipper không hợp lệ (phải là UUID).")
            .bail(),
        body("note")
            .optional({ nullable: true })
            .isString()
            .withMessage("Ghi chú phân công phải là chuỗi.")
            .bail()
            .trim()
            .isLength({ max: 1000 })
            .withMessage("Ghi chú phân công không được vượt quá 1000 ký tự.")
            .bail()
    ],
    validate,
    controller.assignOrderToShipper
);

router.patch(
    "/admin/:id/status",
    restrictTo("Admin", "Manager", "Employee"),
    attachStaffBranchScope,
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("status")
            .notEmpty()
            .withMessage("Trạng thái đơn hàng không được để trống.")
            .bail()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái đơn hàng phải là số nguyên từ 0 đến 4.")
            .bail(),
        body("currentStatus")
            .optional()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái hiện tại phải là số nguyên từ 0 đến 4.")
            .bail(),
        body("note")
            .optional()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Ghi chú không được vượt quá 255 ký tự.")
            .bail()
    ],
    validate,
    controller.updateAdminOrderStatus
);

router.get(
    "/:id",
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail()
    ],
    validate,
    controller.getOrderDetails
);

router.post(
    "/:id/reorder",
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail()
    ],
    validate,
    controller.reorder
);

router.post(
    "/:id/payment-url",
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("returnUrl")
            .optional()
            .isURL({ require_tld: false })
            .withMessage("returnUrl không hợp lệ.")
            .bail()
    ],
    validate,
    controller.createPaymentUrl
);

router.patch(
    "/:id/cancel",
    restrictTo("Customer", "Admin"),
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("reason")
            .optional()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Lý do hủy đơn không được vượt quá 255 ký tự.")
            .bail(),
        body("currentStatus")
            .optional({ nullable: true })
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái hiện tại phải là số nguyên từ 0 đến 4.")
            .bail()
            .toInt()
    ],
    validate,
    controller.cancelOrder
);

router.patch(
    "/:id/status",
    restrictTo("Admin", "Manager", "Employee"),
    attachStaffBranchScope,
    [
        param("id")
            .isUUID()
            .withMessage("Mã đơn hàng không hợp lệ (phải là UUID).")
            .bail(),
        body("status")
            .notEmpty()
            .withMessage("Trạng thái đơn hàng không được để trống.")
            .bail()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái đơn hàng phải là số nguyên từ 0 đến 4.")
            .bail(),
        body("currentStatus")
            .optional()
            .isInt({ min: 0, max: 4 })
            .withMessage("Trạng thái hiện tại phải là số nguyên từ 0 đến 4.")
            .bail(),
        body("note")
            .optional()
            .trim()
            .isLength({ max: 255 })
            .withMessage("Ghi chú không được vượt quá 255 ký tự.")
            .bail()
    ],
    validate,
    controller.updateAdminOrderStatus
);

module.exports = router;

