const orderService = require("../services/orderService");
const orderAssignmentService = require("../services/orderAssignmentService");
const auditLogService = require("../services/auditLogService");
const AppError = require("../utils/AppError");

async function createOrder(req, res, next) {
    try {
        const userId = req.user.id;
        const result = await orderService.createOrderFromCart(userId, req.body);
        return res.status(201).json({
            status: "success",
            message: "Tạo đơn hàng thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function cancelOrder(req, res, next) {
    try {
        const userId = req.user.id;
        const result = await orderService.cancelOrder(req.params.id, userId, {
            reason: req.body.reason,
            currentStatus: req.body.currentStatus,
            actorRole: req.user.role,
            employeeId: req.user.role === "Employee" ? userId : null
        });
        return res.status(200).json({
            status: "success",
            message: "Hủy đơn hàng thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function updateStatus(req, res, next) {
    try {
        const beforeOrder = await orderService.getOrderDetails(req.params.id, null, { actorRole: "Admin" });
        const result = await orderService.updateOrderStatus(req.params.id, req.body.status, {
            currentStatus: req.body.currentStatus,
            note: req.body.note
        });
        await auditLogService.recordBestEffort(req, { action: "UPDATE_ORDER_STATUS", entityType: "ORDER", entityId: req.params.id, beforeData: beforeOrder, afterData: result });
        return res.status(200).json({
            status: "success",
            message: "Cập nhật trạng thái đơn hàng thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function getAllOrdersForAdmin(req, res, next) {
    try {
        const filters = req.scopedBranchId !== null && req.scopedBranchId !== undefined
            ? { ...req.query, branchId: req.scopedBranchId }
            : req.query;
        const result = await orderService.getAllOrdersForAdmin(filters);
        return res.status(200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function updateAdminOrderStatus(req, res, next) {
    try {
        const beforeOrder = await orderService.getOrderDetails(req.params.id, null, { actorRole: "Admin" });
        if (req.scopedBranchId !== null && req.scopedBranchId !== undefined
            && Number(beforeOrder.branch_id) !== Number(req.scopedBranchId)) {
            throw new AppError("Bạn không có quyền thao tác trên chi nhánh khác.", 403);
        }
        const result = await orderService.updateOrderStatus(req.params.id, req.body.status, {
            currentStatus: req.body.currentStatus,
            note: req.body.note,
            actorRole: req.user.role,
            actorId: req.user.id
        });
        await auditLogService.recordBestEffort(req, { action: "UPDATE_ORDER_STATUS", entityType: "ORDER", entityId: req.params.id, beforeData: beforeOrder, afterData: result });
        return res.status(200).json({
            status: "success",
            message: "Cập nhật trạng thái đơn hàng thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function assignOrderToShipper(req, res, next) {
    try {
        if (req.scopedBranchId !== null && req.scopedBranchId !== undefined) {
            const order = await orderService.getOrderDetails(req.params.id, null, { actorRole: "Admin" });
            if (Number(order.branch_id) !== Number(req.scopedBranchId)) {
                throw new AppError("Bạn không có quyền thao tác trên chi nhánh khác.", 403);
            }
        }
        const result = await orderAssignmentService.assignInternalOrderToShipper({
            orderId: req.params.id,
            shipperId: req.body.shipperId,
            assignedBy: req.user.id,
            note: req.body.note
        });
        await auditLogService.recordBestEffort(req, {
            action: "ASSIGN_ORDER_SHIPPER",
            entityType: "ORDER_ASSIGNMENT",
            entityId: result.id || req.params.id,
            beforeData: result.beforeData,
            afterData: result.afterData
        });
        return res.status(201).json({
            status: "success",
            message: "Phân công đơn hàng cho shipper thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function getEmployeeOrders(req, res, next) {
    try {
        const { page, limit, status } = req.query;
        const result = await orderService.getEmployeeOrders(req.user.id, { page, limit, status });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        next(error);
    }
}

async function getEmployeeOrderDetails(req, res, next) {
    try {
        const result = await orderService.getOrderDetails(req.params.id, req.user.id, { actorRole: "Employee" });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        next(error);
    }
}

async function updateEmployeeOrderStatus(req, res, next) {
    try {
        const beforeOrder = await orderService.getOrderDetails(req.params.id, req.user.id, { actorRole: "Employee" });
        const result = await orderService.updateOrderStatus(req.params.id, req.body.status, {
            currentStatus: req.body.currentStatus,
            note: req.body.note,
            actorRole: "Employee",
            actorId: req.user.id
        });
        await auditLogService.recordBestEffort(req, {
            action: "UPDATE_ORDER_STATUS",
            entityType: "ORDER",
            entityId: req.params.id,
            beforeData: beforeOrder,
            afterData: result
        });
        return res.status(200).json({ status: "success", message: "Cập nhật trạng thái đơn hàng thành công.", data: result });
    } catch (error) {
        next(error);
    }
}

async function getUserOrders(req, res, next) {
    try {
        const userId = req.user.id;
        const { page, limit, status } = req.query;
        const result = await orderService.getUserOrders(userId, { page, limit, status });
        return res.status(200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function getOrderDetails(req, res, next) {
    try {
        const userId = req.user.id;
        const result = await orderService.getOrderDetails(req.params.id, userId, { actorRole: req.user.role });
        return res.status(200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function reorder(req, res, next) {
    try {
        const userId = req.user.id;
        const result = await orderService.reorder(req.params.id, userId);
        return res.status(200).json({
            status: "success",
            message: "Đã thêm các sản phẩm từ đơn hàng cũ vào giỏ hàng.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function createPaymentUrl(req, res, next) {
    try {
        const userId = req.user.id;
        const ipAddr = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
        const result = await orderService.createPaymentUrlForOrder(req.params.id, userId, {
            ipAddr,
            returnUrl: req.body.returnUrl,
            actorRole: req.user.role
        });
        return res.status(200).json({
            status: "success",
            message: "Tạo URL thanh toán VNPAY thành công.",
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function handleVNPayReturn(req, res, next) {
    try {
        const result = await orderService.processPaymentReturn(req.query);
        const statusCode = result.isSuccess ? 200 : 400;
        return res.status(statusCode).json({
            status: result.isSuccess ? "success" : "fail",
            message: result.message,
            data: result
        });
    } catch (error) {
        next(error);
    }
}

async function handleVNPayIPN(req, res, next) {
    try {
        const result = await orderService.processPaymentIPN(req.query);
        return res.status(200).json(result);
    } catch (error) {
        next(error);
    }
}

async function getShippingRule(req, res, next) {
    try {
        const rule = await orderService.getShippingRule();
        return res.status(200).json({
            status: "success",
            data: rule
        });
    } catch (error) {
        next(error);
    }
}

module.exports = {
    createOrder,
    cancelOrder,
    updateStatus,
    updateAdminOrderStatus,
    getEmployeeOrders,
    getEmployeeOrderDetails,
    updateEmployeeOrderStatus,
    getUserOrders,
    getOrderDetails,
    getAllOrdersForAdmin,
    assignOrderToShipper,
    reorder,
    createPaymentUrl,
    handleVNPayReturn,
    handleVNPayIPN,
    getShippingRule
};

