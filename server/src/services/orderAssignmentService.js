const { v4: uuidv4, validate: validateUuid } = require("uuid");
const { sql } = require("../config/connectDB");
const AppError = require("../utils/AppError");
const orderAssignmentModel = require("../models/orderAssignmentModel");
const auditLogService = require("./auditLogService");
const notificationService = require("./notificationService");
const cloudinaryService = require("./cloudinaryService");
const { ASSIGNMENT_STATUSES } = require("../constants/orderAssignmentStatuses");

function parseGhnInfo(value) {
    if (!value) return {};
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return {};
    }
}

function buildShippingInfo(value) {
    const info = parseGhnInfo(value);
    return {
        provinceId: info.provinceId || null,
        districtId: info.districtId || null,
        wardCode: info.wardCode || null,
        deliveryType: info.deliveryType || null,
        estimatedDelivery: info.estimatedDelivery || null,
        address: info.address || null,
        distanceKm: info.distanceKm ?? null,
        isDistanceApproximate: Boolean(info.isDistanceApproximate),
        receiverName: info.receiverName || null,
        phone: info.phone || null,
        note: info.note || null
    };
}

function validateId(value, label) {
    if (!value || !validateUuid(String(value))) {
        throw new AppError(`${label} không hợp lệ.`, 400);
    }
    return String(value);
}


function isInternalDeliveryType(value) {
    const normalized = String(value || "").trim().toUpperCase();
    return normalized === "INTERNAL";
}

async function getAssignmentsForShipper({ shipperId, status = null, search = null, page = 1, limit = 20 } = {}) {
    const normalizedShipperId = validateId(shipperId, "ID shipper");
    const normalizedStatus = status ? String(status).trim().toUpperCase() : null;
    const normalizedSearch = search === null || search === undefined ? null : String(search).trim();
    if (normalizedStatus && !ASSIGNMENT_STATUSES.includes(normalizedStatus)) {
        throw new AppError("Trạng thái phân công không hợp lệ.", 400);
    }

    const user = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, null);
    if (!user || Number(user.isDelete) === 1) {
        throw new AppError("Tài khoản shipper không tồn tại hoặc đã bị khóa.", 403);
    }
    if (user.role !== "Shipper" || Number(user.isVerified) !== 1 || !user.branch_id) {
        throw new AppError("Tài khoản không có quyền Shipper hợp lệ hoặc chưa được gán chi nhánh.", 403);
    }
    const branch = await orderAssignmentModel.findBranchForUpdate(user.branch_id, null);
    if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
        throw new AppError("Chi nhánh Shipper không hoạt động.", 403);
    }

    const result = await orderAssignmentModel.findForShipper({
        shipperId: normalizedShipperId,
        status: normalizedStatus,
        search: normalizedSearch,
        page,
        limit
    });

    return {
        ...result,
        // KAN-204: Shipper luôn nhận được thông tin chi nhánh trực thuộc, kể cả khi chưa có đơn
        branch: {
            id: branch.id,
            code: branch.code || null,
            name: branch.name || null,
            address: branch.address || null,
            phone: branch.phone || null,
            lat: branch.lat === null || branch.lat === undefined ? null : Number(branch.lat),
            lng: branch.lng === null || branch.lng === undefined ? null : Number(branch.lng)
        },
        assignments: result.assignments.map((assignment) => {
            const shippingInfo = buildShippingInfo(assignment.ghn_info);
            let branchSnap = null;
            try {
                const parsedGhn = typeof assignment.ghn_info === "string"
                    ? JSON.parse(assignment.ghn_info)
                    : assignment.ghn_info;
                if (parsedGhn && typeof parsedGhn.branchSnapshot === "object") {
                    branchSnap = parsedGhn.branchSnapshot;
                }
            } catch {
                branchSnap = null;
            }
            const resolvedBranchLat = branchSnap?.lat ?? assignment.branchLat ?? null;
            const resolvedBranchLng = branchSnap?.lng ?? assignment.branchLng ?? null;
            return {
                id: assignment.id,
                orderId: assignment.order_id,
                shipperId: assignment.shipper_id,
                assignedBy: assignment.assigned_by,
                status: assignment.status,
                isActive: Boolean(assignment.isActive),
                assignedAt: assignment.assignedAt,
                acceptedAt: assignment.acceptedAt,
                rejectedAt: assignment.rejectedAt,
                completedAt: assignment.completedAt,
                cancelledAt: assignment.cancelledAt,
                rejectionReason: assignment.rejectionReason,
                cancellationReason: assignment.cancellationReason,
                note: assignment.assignment_note || assignment.note,
                assignmentNote: assignment.assignment_note || assignment.note,
                completionNote: assignment.completion_note,
                createdAt: assignment.createdAt,
                updatedAt: assignment.updatedAt,
                order: {
                    status: assignment.orderStatus,
                    total: assignment.total,
                    totalQuantity: assignment.total_quantity,
                    paymentMethod: assignment.payment_method,
                    deliveryProofImage: assignment.delivery_proof_image || null,
                    deliveryLat: assignment.delivery_lat === null || assignment.delivery_lat === undefined ? null : Number(assignment.delivery_lat),
                    deliveryLng: assignment.delivery_lng === null || assignment.delivery_lng === undefined ? null : Number(assignment.delivery_lng),
                    distanceKm: assignment.distance_km === null || assignment.distance_km === undefined ? null : Number(assignment.distance_km),
                    branchId: assignment.orderBranchId,
                    branchCode: assignment.branchCode,
                    branchName: assignment.branchName,
                    branchAddress: assignment.branchAddress,
                    branchPhone: assignment.branchPhone,
                    branchLat: resolvedBranchLat === null || resolvedBranchLat === undefined ? null : Number(resolvedBranchLat),
                    branchLng: resolvedBranchLng === null || resolvedBranchLng === undefined ? null : Number(resolvedBranchLng),
                    shippingInfo
                }
            };
        })
    };
}

async function assignInternalOrderToShipper({ orderId, shipperId, assignedBy, note = null } = {}) {
    const normalizedOrderId = validateId(orderId, "Mã đơn hàng");
    const normalizedShipperId = validateId(shipperId, "ID shipper");
    const normalizedAssignedBy = validateId(assignedBy, "ID người phân công");
    const cleanNote = note === null || note === undefined ? null : String(note).trim();

    if (cleanNote && cleanNote.length > 1000) {
        throw new AppError("Ghi chú phân công không được vượt quá 1000 ký tự.", 400);
    }

    const pool = await orderAssignmentModel.connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const shipperSnapshot = await orderAssignmentModel.findUserSnapshot(normalizedShipperId, transaction);
        const orderSnapshot = await orderAssignmentModel.findOrderSnapshot(normalizedOrderId, transaction);
        if (!orderSnapshot) {
            throw new AppError("Không tìm thấy đơn hàng.", 404);
        }
        if (!shipperSnapshot || shipperSnapshot.role !== "Shipper" || Number(shipperSnapshot.isDelete) === 1
            || Number(shipperSnapshot.isVerified) !== 1 || !shipperSnapshot.branch_id) {
            throw new AppError("Shipper không tồn tại, chưa xác minh hoặc chưa được gán chi nhánh.", 404);
        }
        if (!orderSnapshot.branch_id || Number(orderSnapshot.branch_id) !== Number(shipperSnapshot.branch_id)) {
            throw new AppError("Shipper và đơn hàng phải thuộc cùng một chi nhánh.", 409);
        }

        const branchIds = [...new Set([Number(shipperSnapshot.branch_id), Number(orderSnapshot.branch_id)])].sort((a, b) => a - b);
        const branches = [];
        for (const branchId of branchIds) {
            const branch = await orderAssignmentModel.findBranchForUpdate(branchId, transaction);
            if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
                throw new AppError("Chi nhánh của đơn hàng hoặc Shipper không hoạt động.", 409);
            }
            branches.push(branch);
        }

        const shipper = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, transaction);
        if (!shipper || shipper.role !== "Shipper" || Number(shipper.isDelete) === 1
            || Number(shipper.isVerified) !== 1
            || Number(shipper.branch_id) !== Number(shipperSnapshot.branch_id)) {
            throw new AppError("Shipper đã thay đổi trạng thái hoặc chi nhánh; vui lòng tải lại.", 409);
        }

        const order = await orderAssignmentModel.findOrderForAssignment(normalizedOrderId, transaction);
        if (!order || Number(order.branch_id) !== Number(orderSnapshot.branch_id)) {
            throw new AppError("Đơn hàng đã thay đổi chi nhánh hoặc không còn tồn tại.", 409);
        }
        if (Number(order.branch_id) !== Number(shipper.branch_id)) {
            throw new AppError("Shipper và đơn hàng phải thuộc cùng một chi nhánh.", 409);
        }

        const activeAssignment = await orderAssignmentModel.findActiveByOrderId(normalizedOrderId, transaction);
        if (activeAssignment) {
            throw new AppError("Đơn hàng đã có một phân công đang hoạt động.", 409);
        }

        const ghnInfo = parseGhnInfo(order.ghn_info);
        if (!isInternalDeliveryType(ghnInfo.deliveryType)) {
            throw new AppError("Chỉ đơn giao nội thành TP.HCM mới được phân công cho shipper nội bộ.", 400);
        }

        if (Number(order.status) !== 1) {
            throw new AppError("Chỉ đơn đã xác nhận hoặc đã thanh toán mới được phân công.", 400);
        }

        const assigner = await orderAssignmentModel.findUserForAssignment(normalizedAssignedBy, transaction);
        if (!assigner || Number(assigner.isDelete) === 1) {
            throw new AppError("Người phân công không tồn tại hoặc đã bị khóa.", 403);
        }
        if (assigner.role !== "Admin") {
            throw new AppError("Chỉ Admin mới được phân công đơn hàng.", 403);
        }

        const assignment = await orderAssignmentModel.create({
            id: uuidv4(),
            orderId: normalizedOrderId,
            shipperId: normalizedShipperId,
            assignedBy: normalizedAssignedBy,
            note: cleanNote || null
        }, transaction);

        await transaction.commit();
        return {
            ...assignment,
            beforeData: { assignment: null, order: { id: normalizedOrderId, status: Number(order.status) } },
            afterData: { assignment, order: { id: normalizedOrderId, status: Number(order.status) } }
        };
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void error;
        }
        orderAssignmentModel.handleAssignmentWriteError(error);
    }
}

async function updateAssignmentByShipper({ assignmentId, shipperId, action, rejectionReason = null, auditRequest = null } = {}) {
    const normalizedAssignmentId = validateId(assignmentId, "Mã phân công");
    const normalizedShipperId = validateId(shipperId, "ID shipper");
    const normalizedAction = String(action || "").trim().toUpperCase();
    if (!["ACCEPT", "REJECT"].includes(normalizedAction)) {
        throw new AppError("Thao tác phân công không hợp lệ.", 400);
    }

    const reason = rejectionReason === null || rejectionReason === undefined ? "" : String(rejectionReason).trim();
    if (normalizedAction === "REJECT" && !reason) {
        throw new AppError("Lý do từ chối nhận đơn không được để trống.", 400);
    }
    if (reason.length > 500) {
        throw new AppError("Lý do từ chối không được vượt quá 500 ký tự.", 400);
    }

    const pool = await orderAssignmentModel.connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const shipperSnapshot = await orderAssignmentModel.findUserSnapshot(normalizedShipperId, transaction);
        if (!shipperSnapshot?.branch_id) {
            throw new AppError("Shipper chưa được gán chi nhánh.", 403);
        }
        const branch = await orderAssignmentModel.findBranchForUpdate(shipperSnapshot.branch_id, transaction);
        if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
            throw new AppError("Chi nhánh Shipper không hoạt động.", 403);
        }
        const shipper = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, transaction);
        if (!shipper || Number(shipper.isDelete) === 1 || shipper.role !== "Shipper" || Number(shipper.isVerified) !== 1
            || Number(shipper.branch_id) !== Number(shipperSnapshot.branch_id)) {
            throw new AppError("Tài khoản Shipper không tồn tại, chưa xác minh hoặc đã thay đổi chi nhánh.", 403);
        }

        const assignment = await orderAssignmentModel.findAssignmentWithOrderForUpdate(normalizedAssignmentId, transaction);
        if (!assignment) {
            throw new AppError("Không tìm thấy phân công.", 404);
        }
        if (assignment.shipper_id !== normalizedShipperId) {
            throw new AppError("Bạn không có quyền thao tác phân công này.", 403);
        }
        if (Number(assignment.orderBranchId) !== Number(shipper.branch_id)) {
            throw new AppError("Phân công không thuộc chi nhánh Shipper.", 403);
        }
        if (assignment.status !== "ASSIGNED" || !assignment.isActive) {
            throw new AppError("Phân công không còn ở trạng thái chờ xử lý.", 409);
        }

        if (normalizedAction === "ACCEPT") {
            if (Number(assignment.orderStatus) !== 1) {
                throw new AppError("Đơn hàng không còn ở trạng thái sẵn sàng giao.", 409);
            }
            if (!isInternalDeliveryType(parseGhnInfo(assignment.ghn_info).deliveryType)) {
                throw new AppError("Chỉ đơn giao nội thành mới được shipper nội bộ nhận.", 409);
            }
            const updatedOrder = await orderAssignmentModel.updateOrderToShipping(assignment.order_id, transaction);
            if (!updatedOrder) {
                throw new AppError("Trạng thái đơn hàng đã thay đổi, vui lòng tải lại.", 409);
            }
        }

        const updated = normalizedAction === "ACCEPT"
            ? await orderAssignmentModel.updateAccepted(normalizedAssignmentId, normalizedShipperId, transaction)
            : await orderAssignmentModel.updateRejected(normalizedAssignmentId, normalizedShipperId, reason, transaction);
        if (!updated) {
            throw new AppError("Phân công đã được xử lý bởi thao tác khác.", 409);
        }

        if (normalizedAction === "ACCEPT" && auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "UPDATE_ORDER_STATUS",
                entityType: "ORDER",
                entityId: assignment.order_id,
                beforeData: { id: assignment.order_id, status: assignment.orderStatus },
                afterData: { id: assignment.order_id, status: 2 }
            }, transaction);
        }

        await transaction.commit();
        return updated;
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void error;
        }
        orderAssignmentModel.handleAssignmentWriteError(error);
    }
}

function assertShipperCanUploadDeliveryProof(assignment, shipperId, branchId) {
    if (!assignment) {
        throw new AppError("Không tìm thấy phân công.", 404);
    }
    if (assignment.shipper_id !== shipperId) {
        throw new AppError("Bạn không có quyền tải ảnh minh chứng cho phân công này.", 403);
    }
    if (Number(assignment.orderBranchId) !== Number(branchId)) {
        throw new AppError("Phân công không thuộc chi nhánh Shipper.", 403);
    }
    if (Number(assignment.orderStatus) === 3 || assignment.status === "COMPLETED") {
        throw new AppError("Đơn hàng đã hoàn thành, không thể tải hoặc thay đổi ảnh minh chứng.", 409);
    }
    if (assignment.status !== "ACCEPTED" || !assignment.isActive) {
        throw new AppError("Chỉ phân công đang giao mới được tải ảnh minh chứng giao hàng.", 409);
    }
    if (Number(assignment.orderStatus) !== 2) {
        throw new AppError("Đơn hàng không ở trạng thái đang giao.", 409);
    }
}

async function uploadDeliveryProof({ assignmentId, shipperId, imageFile = null } = {}) {
    const normalizedAssignmentId = validateId(assignmentId, "Mã phân công");
    const normalizedShipperId = validateId(shipperId, "ID shipper");
    if (!imageFile || !Buffer.isBuffer(imageFile.buffer) || imageFile.buffer.length === 0) {
        throw new AppError("Vui lòng chọn một ảnh minh chứng giao hàng hợp lệ.", 400);
    }

    const pool = await orderAssignmentModel.connectDB();
    const precheckTx = new sql.Transaction(pool);
    await precheckTx.begin();
    let precheckedOrderId;
    try {
        const shipper = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, precheckTx);
        if (!shipper || Number(shipper.isDelete) === 1 || shipper.role !== "Shipper"
            || Number(shipper.isVerified) !== 1 || !shipper.branch_id) {
            throw new AppError("Tài khoản Shipper không tồn tại, chưa xác minh hoặc chưa được gán chi nhánh.", 403);
        }
        const branch = await orderAssignmentModel.findBranchForUpdate(shipper.branch_id, precheckTx);
        if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
            throw new AppError("Chi nhánh Shipper không hoạt động.", 403);
        }
        const assignment = await orderAssignmentModel.findAssignmentWithOrderForUpdate(normalizedAssignmentId, precheckTx);
        assertShipperCanUploadDeliveryProof(assignment, normalizedShipperId, shipper.branch_id);
        precheckedOrderId = assignment.order_id;
        await precheckTx.commit();
    } catch (error) {
        try {
            await precheckTx.rollback();
        } catch {
            void error;
        }
        orderAssignmentModel.handleAssignmentWriteError(error);
    }

    return cloudinaryService.persistUploadedImage(
        imageFile.buffer,
        `website/delivery-proofs/${precheckedOrderId}`,
        async (imageUrl) => {
            const transaction = new sql.Transaction(pool);
            await transaction.begin();
            try {
                const shipperSnapshot = await orderAssignmentModel.findUserSnapshot(normalizedShipperId, transaction);
                if (!shipperSnapshot?.branch_id) {
                    throw new AppError("Shipper chưa được gán chi nhánh.", 403);
                }
                const branch = await orderAssignmentModel.findBranchForUpdate(shipperSnapshot.branch_id, transaction);
                if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
                    throw new AppError("Chi nhánh Shipper không hoạt động.", 403);
                }
                const shipper = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, transaction);
                if (!shipper || Number(shipper.isDelete) === 1 || shipper.role !== "Shipper"
                    || Number(shipper.isVerified) !== 1
                    || Number(shipper.branch_id) !== Number(shipperSnapshot.branch_id)) {
                    throw new AppError("Tài khoản Shipper không tồn tại, chưa xác minh hoặc đã thay đổi chi nhánh.", 403);
                }
                const assignment = await orderAssignmentModel.findAssignmentWithOrderForUpdate(normalizedAssignmentId, transaction);
                assertShipperCanUploadDeliveryProof(assignment, normalizedShipperId, shipper.branch_id);

                const updatedOrder = await orderAssignmentModel.updateOrderDeliveryProofImage(assignment.order_id, imageUrl, transaction);
                if (!updatedOrder) {
                    throw new AppError("Trạng thái đơn đã thay đổi, không thể cập nhật ảnh minh chứng.", 409);
                }
                await transaction.commit();
                return {
                    assignmentId: assignment.id,
                    orderId: assignment.order_id,
                    deliveryProofImage: updatedOrder.delivery_proof_image
                };
            } catch (error) {
                try {
                    await transaction.rollback();
                } catch {
                    void error;
                }
                orderAssignmentModel.handleAssignmentWriteError(error);
            }
        }
    );
}

async function completeAssignment({ assignmentId, shipperId, note = null, codCollected = false, auditRequest = null } = {}) {
    const normalizedAssignmentId = validateId(assignmentId, "Mã phân công");
    const normalizedShipperId = validateId(shipperId, "ID shipper");
    const cleanNote = note === null || note === undefined ? null : String(note).trim();
    if (cleanNote && cleanNote.length > 1000) {
        throw new AppError("Ghi chú hoàn tất giao hàng không được vượt quá 1000 ký tự.", 400);
    }

    const pool = await orderAssignmentModel.connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const shipperSnapshot = await orderAssignmentModel.findUserSnapshot(normalizedShipperId, transaction);
        if (!shipperSnapshot?.branch_id) {
            throw new AppError("Shipper chưa được gán chi nhánh.", 403);
        }
        const branch = await orderAssignmentModel.findBranchForUpdate(shipperSnapshot.branch_id, transaction);
        if (!branch || Number(branch.isDelete) === 1 || Number(branch.is_active) !== 1) {
            throw new AppError("Chi nhánh Shipper không hoạt động.", 403);
        }
        const shipper = await orderAssignmentModel.findUserForAssignment(normalizedShipperId, transaction);
        if (!shipper || Number(shipper.isDelete) === 1 || shipper.role !== "Shipper" || Number(shipper.isVerified) !== 1
            || Number(shipper.branch_id) !== Number(shipperSnapshot.branch_id)) {
            throw new AppError("Tài khoản Shipper không tồn tại, chưa xác minh hoặc đã thay đổi chi nhánh.", 403);
        }

        const assignment = await orderAssignmentModel.findAssignmentWithOrderForUpdate(normalizedAssignmentId, transaction);
        if (!assignment) {
            throw new AppError("Không tìm thấy phân công.", 404);
        }
        if (assignment.shipper_id !== normalizedShipperId) {
            throw new AppError("Bạn không có quyền thao tác phân công này.", 403);
        }
        if (Number(assignment.orderBranchId) !== Number(shipper.branch_id)) {
            throw new AppError("Phân công không thuộc chi nhánh Shipper.", 403);
        }
        if (assignment.status !== "ACCEPTED" || !assignment.isActive) {
            throw new AppError("Chỉ phân công đã được nhận mới có thể hoàn tất.", 409);
        }
        if (Number(assignment.orderStatus) !== 2) {
            throw new AppError("Đơn hàng không còn ở trạng thái đang giao.", 409);
        }
        if (!assignment.delivery_proof_image || !String(assignment.delivery_proof_image).trim()) {
            throw new AppError("Vui lòng tải lên ảnh minh chứng giao hàng trước khi xác nhận hoàn tất.", 400);
        }
        if (String(assignment.payment_method || "").toUpperCase() === "COD" && codCollected !== true) {
            throw new AppError("Vui lòng xác nhận đã thu đủ tiền COD trước khi hoàn tất đơn.", 400);
        }

        const updatedOrder = await orderAssignmentModel.updateOrderToDelivered(assignment.order_id, transaction);
        if (!updatedOrder) {
            throw new AppError("Trạng thái đơn hàng đã thay đổi, vui lòng tải lại.", 409);
        }
        const updated = await orderAssignmentModel.updateCompleted(normalizedAssignmentId, normalizedShipperId, cleanNote || null, transaction);
        if (!updated) {
            throw new AppError("Phân công đã được xử lý bởi thao tác khác.", 409);
        }

        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "UPDATE_ORDER_STATUS",
                entityType: "ORDER",
                entityId: assignment.order_id,
                beforeData: { id: assignment.order_id, status: assignment.orderStatus },
                afterData: { id: assignment.order_id, status: 3 }
            }, transaction);
        }

        await transaction.commit();

        await notificationService.notifyOrderStatusChangeSafe({
            userId: assignment.orderUserId,
            orderId: assignment.order_id,
            status: updatedOrder.status ?? 3
        });

        return {
            ...updated,
            deliveryProofImage: updatedOrder.delivery_proof_image || assignment.delivery_proof_image || null
        };
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void error;
        }
        orderAssignmentModel.handleAssignmentWriteError(error);
    }
}

module.exports = {
    assignInternalOrderToShipper,
    getAssignmentsForShipper,
    updateAssignmentByShipper,
    uploadDeliveryProof,
    completeAssignment
};
