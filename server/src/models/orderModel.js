const { v4: uuidv4 } = require("uuid");
const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");
const orderItemModel = require("./orderItemModel");
const { statsCache } = require("../utils/statsCache");

const qualifiedOrderColumns = "dbo.orders.id, dbo.orders.user_id, dbo.orders.branch_id, dbo.orders.inventory_branch_id, dbo.orders.total, dbo.orders.total_quantity, dbo.orders.status, dbo.orders.pay_url, dbo.orders.discount, dbo.orders.shipping_discount, dbo.orders.payment_method, dbo.orders.ghn_info, dbo.orders.ghn_response, dbo.orders.ghn_code, dbo.orders.ghn_fee, dbo.orders.createdAt, dbo.orders.updatedAt, dbo.orders.completedAt";
const currentBranchColumns = "orderBranch.name AS current_branch_name, orderBranch.code AS current_branch_code, orderBranch.address AS current_branch_address, orderBranch.phone AS current_branch_phone";
const insertedOrderColumns = "INSERTED.id, INSERTED.user_id, INSERTED.branch_id, INSERTED.inventory_branch_id, INSERTED.total, INSERTED.total_quantity, INSERTED.status, INSERTED.pay_url, INSERTED.discount, INSERTED.shipping_discount, INSERTED.payment_method, INSERTED.ghn_info, INSERTED.ghn_response, INSERTED.ghn_code, INSERTED.ghn_fee, INSERTED.createdAt, INSERTED.updatedAt, INSERTED.completedAt";

function handleOrderWriteError(error) {
    if (error && (error.number === 2601 || error.number === 2627)) {
        throw new AppError("Mã đơn hàng đã tồn tại.", 409, error);
    }
    if (error && error.number === 547) {
        throw new AppError("Ràng buộc dữ liệu đơn hàng không hợp lệ (người dùng không tồn tại).", 400, error);
    }
    throw error;
}

async function create(orderData, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;

    try {
        const orderId = orderData.id || uuidv4();
        let ghnPayload = null;
        if (typeof orderData.ghnInfo === "object" && orderData.ghnInfo) {
            ghnPayload = { ...orderData.ghnInfo };
        } else if (typeof orderData.ghn_info === "object" && orderData.ghn_info) {
            ghnPayload = { ...orderData.ghn_info };
        } else if (typeof orderData.ghnInfo === "string") {
            try {
                ghnPayload = JSON.parse(orderData.ghnInfo);
            } catch {
                ghnPayload = {};
            }
        } else if (typeof orderData.ghn_info === "string") {
            try {
                ghnPayload = JSON.parse(orderData.ghn_info);
            } catch {
                ghnPayload = {};
            }
        }

        const address = orderData.shippingAddress || orderData.shipping_address || orderData.address;
        const name = orderData.recipientName || orderData.recipient_name || orderData.receiverName;
        const phone = orderData.recipientPhone || orderData.recipient_phone || orderData.phone || orderData.phoneNumber;

        if (address || name || phone) {
            ghnPayload = ghnPayload || {};
            if (address && !ghnPayload.address) {
                ghnPayload.address = address;
            }
            if (name && !ghnPayload.receiverName) {
                ghnPayload.receiverName = name;
            }
            if (phone && !ghnPayload.phone) {
                ghnPayload.phone = phone;
            }
        }

        const req = new sql.Request(executor);
        const result = await req
            .input("id", sql.Char(36), orderId)
            .input("user_id", sql.Char(36), orderData.userId || orderData.user_id || null)
            .input("branch_id", sql.Int, orderData.branchId ?? orderData.branch_id ?? null)
            .input("inventory_branch_id", sql.Int, orderData.inventoryBranchId ?? orderData.inventory_branch_id ?? null)
            .input("total", sql.Int, Math.max(0, Number(orderData.total) || 0))
            .input("total_quantity", sql.Int, Math.max(0, Number(orderData.totalQuantity || orderData.total_quantity) || 0))
            .input("status", sql.Int, Number.isInteger(orderData.status) ? orderData.status : 0)
            .input("pay_url", sql.VarChar(1000), orderData.payUrl || orderData.pay_url || null)
            .input("discount", sql.Int, orderData.discount !== undefined && orderData.discount !== null ? Number(orderData.discount) : null)
            .input("shipping_discount", sql.Int, orderData.shippingDiscount !== undefined && orderData.shippingDiscount !== null ? Number(orderData.shippingDiscount) : null)
            .input("payment_method", sql.VarChar(50), orderData.paymentMethod || orderData.payment_method || "COD")
            .input("ghn_info", sql.NVarChar(sql.MAX), ghnPayload ? JSON.stringify(ghnPayload) : (typeof orderData.ghnInfo === "object" ? JSON.stringify(orderData.ghnInfo) : (orderData.ghnInfo || null)))
            .input("ghn_response", sql.NVarChar(sql.MAX), typeof orderData.ghnResponse === "object" ? JSON.stringify(orderData.ghnResponse) : (orderData.ghnResponse || null))
            .input("ghn_code", sql.VarChar(255), orderData.ghnCode || null)
            .input("ghn_fee", sql.Int, Math.max(0, Number(orderData.ghnFee) || 0))
            .query(`INSERT INTO dbo.orders (id, user_id, branch_id, inventory_branch_id, total, total_quantity, status, pay_url, discount, shipping_discount, payment_method, ghn_info, ghn_response, ghn_code, ghn_fee, createdAt, updatedAt)
                    OUTPUT ${insertedOrderColumns}
                    VALUES (@id, @user_id, @branch_id, @inventory_branch_id, @total, @total_quantity, @status, @pay_url, @discount, @shipping_discount, @payment_method, @ghn_info, @ghn_response, @ghn_code, @ghn_fee, SYSUTCDATETIME(), SYSUTCDATETIME())`);

        statsCache.invalidateAll();
        return result.recordset[0];
    } catch (error) {
        handleOrderWriteError(error);
    }
}

async function createWithItems(orderData, items = [], externalTransaction = null) {
    const pool = await connectDB();
    const isInternal = !externalTransaction;
    const tx = externalTransaction || new sql.Transaction(pool);

    if (isInternal) await tx.begin();

    try {
        const createdOrder = await create(orderData, tx);
        const createdItems = await orderItemModel.createMany(createdOrder.id, items, tx);

        if (isInternal) await tx.commit();
        return { ...createdOrder, items: createdItems };
    } catch (error) {
        if (isInternal) {
            try { await tx.rollback(); } catch { void error; }
        }
        throw error;
    }
}

async function findById(id, { includeItems = true, employeeId = null } = {}) {
    const pool = await connectDB();
    const request = pool.request().input("id", sql.Char(36), id);
    const employeeScope = employeeId ? `
        AND EXISTS (
            SELECT 1
            FROM dbo.Users AS employee
            INNER JOIN dbo.branches AS branch ON branch.id = employee.branch_id
            WHERE employee.id = @employeeId
              AND employee.role = 'Employee'
              AND employee.isDelete = 0
              AND employee.isVerified = 1
              AND employee.branch_id = dbo.orders.branch_id
              AND branch.isDelete = 0
              AND branch.is_active = 1
        )` : "";
    if (employeeId) request.input("employeeId", sql.Char(36), employeeId);
    const result = await request.query(`SELECT ${qualifiedOrderColumns},
                       ${currentBranchColumns},
                       currentAssignment.status AS assignment_status,
                       currentAssignment.note AS assignment_note,
                       currentAssignment.completion_note AS assignment_completion_note,
                       assignmentShipper.full_name AS assignment_shipper_name
                FROM dbo.orders
                LEFT JOIN dbo.branches AS orderBranch ON orderBranch.id = dbo.orders.branch_id
                OUTER APPLY (
                    SELECT TOP 1 oa.status, oa.note, oa.completion_note, oa.shipper_id
                    FROM dbo.order_assignments oa
                    WHERE oa.order_id = dbo.orders.id
                    ORDER BY oa.createdAt DESC, oa.id DESC
                ) currentAssignment
                LEFT JOIN dbo.Users assignmentShipper ON assignmentShipper.id = currentAssignment.shipper_id
                WHERE dbo.orders.id = @id ${employeeScope}`);

    const order = result.recordset[0];
    if (!order) return null;

    let items = [];
    if (includeItems) {
        items = await orderItemModel.findByOrderId(id);
    }
    return { ...order, items };
}

async function findNonterminalByBranchId(branchId, transaction) {
    const result = await new sql.Request(transaction)
        .input("branchId", sql.Int, branchId)
        .query(`SELECT TOP 1 id, status
                FROM dbo.orders WITH (UPDLOCK, HOLDLOCK)
                WHERE branch_id = @branchId AND status NOT IN (3, 4)
                ORDER BY createdAt ASC, id ASC`);
    return result.recordset[0] || null;
}

async function findByUserId(userId, { page = 1, limit = 10, status = null } = {}) {
    const pool = await connectDB();
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;

    let whereSql = "WHERE dbo.orders.user_id = @user_id";
    if (status !== null && status !== undefined && status !== "") whereSql += " AND dbo.orders.status = @status";

    const countReq = pool.request().input("user_id", sql.Char(36), userId);
    if (status !== null && status !== undefined && status !== "") countReq.input("status", sql.Int, Number(status));
    const countRes = await countReq.query(`SELECT COUNT(*) AS total FROM dbo.orders ${whereSql}`);
    const total = countRes.recordset[0].total;

    const listReq = pool.request()
        .input("user_id", sql.Char(36), userId)
        .input("offset", sql.Int, offset)
        .input("limit", sql.Int, safeLimit);
    if (status !== null && status !== undefined && status !== "") listReq.input("status", sql.Int, Number(status));

    const listRes = await listReq.query(`SELECT ${qualifiedOrderColumns},
                                               ${currentBranchColumns},
                                               currentAssignment.id AS assignment_id,
             currentAssignment.status AS assignment_status,
             currentAssignment.isActive AS assignment_is_active,
             currentAssignment.note AS assignment_note,
             currentAssignment.completion_note AS assignment_completion_note
                                         FROM dbo.orders
                                         LEFT JOIN dbo.branches AS orderBranch ON orderBranch.id = dbo.orders.branch_id
                                         OUTER APPLY (
                                              SELECT TOP 1 oa.id, oa.status, oa.isActive, oa.note, oa.completion_note
                                             FROM dbo.order_assignments oa
                                             WHERE oa.order_id = dbo.orders.id
                                             ORDER BY oa.createdAt DESC, oa.id DESC
                                         ) currentAssignment
                                         ${whereSql}
                                         ORDER BY dbo.orders.createdAt DESC
                                         OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);

    return { orders: listRes.recordset, total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) };
}

async function updateStatus(id, nextStatus, expectedCurrentStatus = null, transaction = null, employeeId = null) {
    const safeNext = Number(nextStatus);
    if (expectedCurrentStatus !== null && expectedCurrentStatus !== undefined && Number(expectedCurrentStatus) === safeNext) {
        return await findById(id, { includeItems: false, employeeId });
    }

    const pool = await connectDB();
    const executor = transaction || pool;
    let query = `UPDATE dbo.orders SET status = @nextStatus,
                     completedAt = CASE WHEN @nextStatus = 3 THEN COALESCE(completedAt, GETDATE()) ELSE completedAt END,
                     updatedAt = GETDATE()
                 OUTPUT ${insertedOrderColumns} WHERE id = @id`;

    const req = new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("nextStatus", sql.Int, Number(nextStatus));

    if (expectedCurrentStatus !== null && expectedCurrentStatus !== undefined) {
        query += " AND status = @expectedCurrentStatus";
        req.input("expectedCurrentStatus", sql.Int, Number(expectedCurrentStatus));
    }
    if (employeeId) {
        query += ` AND EXISTS (
            SELECT 1
            FROM dbo.Users AS employee
            INNER JOIN dbo.branches AS branch ON branch.id = employee.branch_id
            WHERE employee.id = @employeeId
              AND employee.role = 'Employee'
              AND employee.isDelete = 0
              AND employee.isVerified = 1
              AND employee.branch_id = dbo.orders.branch_id
              AND branch.isDelete = 0
              AND branch.is_active = 1
        )`;
        req.input("employeeId", sql.Char(36), employeeId);
    }

    const result = await req.query(query);
    const updated = result.recordset[0];
    if (!updated) {
        throw new AppError("Trạng thái đơn hàng đã thay đổi hoặc không tìm thấy đơn hàng, vui lòng thử lại.", 409);
    }
    statsCache.invalidateAll();
    return updated;
}

async function findForEmployee(employeeId, branchId, { page = 1, limit = 10, status = null } = {}) {
    const pool = await connectDB();
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;
    let whereSql = `WHERE dbo.orders.branch_id = @branchId
        AND dbo.orders.branch_id IS NOT NULL
        AND EXISTS (
            SELECT 1 FROM dbo.Users AS employee
            INNER JOIN dbo.branches AS branch ON branch.id = employee.branch_id
            WHERE employee.id = @employeeId
              AND employee.role = 'Employee'
              AND employee.isDelete = 0
              AND employee.isVerified = 1
              AND employee.branch_id = @branchId
              AND branch.isDelete = 0
              AND branch.is_active = 1
        )`;
    const countRequest = pool.request()
        .input("employeeId", sql.Char(36), employeeId)
        .input("branchId", sql.Int, branchId);
    const listRequest = pool.request()
        .input("employeeId", sql.Char(36), employeeId)
        .input("branchId", sql.Int, branchId)
        .input("offset", sql.Int, offset)
        .input("limit", sql.Int, safeLimit);
    if (status !== null && status !== undefined && status !== "") {
        whereSql += " AND dbo.orders.status = @status";
        countRequest.input("status", sql.Int, Number(status));
        listRequest.input("status", sql.Int, Number(status));
    }
    const countResult = await countRequest.query(`SELECT COUNT(*) AS total FROM dbo.orders ${whereSql}`);
    const total = countResult.recordset[0].total;
    const listResult = await listRequest.query(`SELECT ${qualifiedOrderColumns},
            ${currentBranchColumns},
            currentAssignment.id AS assignment_id,
            currentAssignment.status AS assignment_status,
            currentAssignment.isActive AS assignment_is_active,
            currentAssignment.note AS assignment_note,
            currentAssignment.completion_note AS assignment_completion_note
        FROM dbo.orders
        LEFT JOIN dbo.branches AS orderBranch ON orderBranch.id = dbo.orders.branch_id
        OUTER APPLY (
            SELECT TOP 1 oa.id, oa.status, oa.isActive, oa.note, oa.completion_note
            FROM dbo.order_assignments oa
            WHERE oa.order_id = dbo.orders.id
            ORDER BY oa.createdAt DESC, oa.id DESC
        ) currentAssignment
        ${whereSql}
        ORDER BY dbo.orders.createdAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);
    return { orders: listResult.recordset, total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) };
}

async function updatePaymentUrl(id, payUrl, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const result = await new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("pay_url", sql.VarChar(1000), payUrl)
        .query(`UPDATE dbo.orders SET pay_url = @pay_url, updatedAt = GETDATE()
                OUTPUT ${insertedOrderColumns} WHERE id = @id`);
    const updated = result.recordset[0];
    if (!updated) {
        throw new AppError("Không tìm thấy đơn hàng để cập nhật URL thanh toán.", 404);
    }
    return updated;
}

async function updatePaymentSuccess(id, { ghnResponse = null, ghnInfo = null } = {}, transaction = null) {
    const current = await findById(id, { includeItems: false });
    if (!current) {
        throw new AppError("Không tìm thấy đơn hàng để cập nhật thanh toán.", 404);
    }
    if (Number(current.status) === 1) {
        return current;
    }
    if (Number(current.status) !== 0) {
        throw new AppError("Đơn hàng không ở trạng thái chờ thanh toán.", 409);
    }
    if (String(current.payment_method || "").toUpperCase() !== "VNPAY") {
        throw new AppError("Đơn hàng không sử dụng VNPAY.", 409);
    }

    let mergedGhnInfo = ghnInfo;
    if (ghnInfo && typeof ghnInfo === "object") {
        let currentInfo = current.ghn_info;
        if (typeof currentInfo === "string") {
            try { currentInfo = JSON.parse(currentInfo); } catch { currentInfo = {}; }
        }
        mergedGhnInfo = {
            ...(currentInfo || {}),
            ...ghnInfo,
            branchSnapshot: currentInfo?.branchSnapshot || ghnInfo.branchSnapshot
        };
    }

    const pool = await connectDB();
    const executor = transaction || pool;
    const req = new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("ghn_response", sql.NVarChar(sql.MAX), typeof ghnResponse === "object" ? JSON.stringify(ghnResponse) : ghnResponse)
        .input("ghn_info", sql.NVarChar(sql.MAX), typeof mergedGhnInfo === "object" ? JSON.stringify(mergedGhnInfo) : mergedGhnInfo);

    const result = await req.query(`UPDATE dbo.orders 
                                    SET status = 1,
                                        ghn_response = ISNULL(@ghn_response, ghn_response),
                                        ghn_info = ISNULL(@ghn_info, ghn_info),
                                        updatedAt = GETDATE()
                                    OUTPUT ${insertedOrderColumns} 
                                    WHERE id = @id AND status = 0`);
    const updated = result.recordset[0];
    if (!updated) {
        throw new AppError("Trạng thái đơn hàng đã thay đổi hoặc không tìm thấy đơn hàng, vui lòng thử lại.", 409);
    }
    statsCache.invalidateAll();
    return updated;
}

async function recordPaymentFailure(id, { ghnResponse = null } = {}, transaction = null) {
    const pool = await connectDB();
    const executor = transaction || pool;
    const req = new sql.Request(executor)
        .input("id", sql.Char(36), id)
        .input("ghn_response", sql.NVarChar(sql.MAX), typeof ghnResponse === "object" ? JSON.stringify(ghnResponse) : ghnResponse);

    const result = await req.query(`UPDATE dbo.orders 
                                    SET ghn_response = ISNULL(@ghn_response, ghn_response),
                                        updatedAt = GETDATE()
                                    OUTPUT ${insertedOrderColumns} 
                                    WHERE id = @id`);
    return result.recordset[0] || null;
}

async function findAllForAdmin({
    page = 1,
    limit = 10,
    search = null,
    status = null,
    paymentMethod = null,
    deliveryType = null,
    branchId = null,
    fromDate = null,
    toDate = null,
    sortBy = "createdAt",
    sortOrder = "DESC"
} = {}) {
    const pool = await connectDB();
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const countReq = pool.request();
    const listReq = pool.request();

    if (search && typeof search === "string" && search.trim() !== "") {
        const cleanSearch = `%${search.trim()}%`;
        conditions.push(`(
            o.id LIKE @search 
            OR u.full_name LIKE @search 
            OR u.email LIKE @search 
            OR u.phone_number LIKE @search 
            OR o.ghn_code LIKE @search 
            OR o.ghn_info LIKE @search
        )`);
        countReq.input("search", sql.NVarChar(255), cleanSearch);
        listReq.input("search", sql.NVarChar(255), cleanSearch);
    }

    if (status !== null && status !== undefined && status !== "") {
        conditions.push("o.status = @status");
        countReq.input("status", sql.Int, Number(status));
        listReq.input("status", sql.Int, Number(status));
    }

    if (paymentMethod && typeof paymentMethod === "string" && paymentMethod.trim() !== "") {
        conditions.push("o.payment_method = @paymentMethod");
        countReq.input("paymentMethod", sql.VarChar(50), paymentMethod.trim().toUpperCase());
        listReq.input("paymentMethod", sql.VarChar(50), paymentMethod.trim().toUpperCase());
    }

    if (deliveryType) {
        conditions.push("JSON_VALUE(o.ghn_info, '$.deliveryType') = @deliveryType");
        countReq.input("deliveryType", sql.VarChar(20), deliveryType);
        listReq.input("deliveryType", sql.VarChar(20), deliveryType);
    }

    if (branchId !== null && branchId !== undefined && branchId !== "") {
        conditions.push("o.branch_id = @branchId");
        countReq.input("branchId", sql.Int, Number(branchId));
        listReq.input("branchId", sql.Int, Number(branchId));
    }

    if (fromDate) {
        conditions.push("o.createdAt >= @fromDate");
        countReq.input("fromDate", sql.DateTime, new Date(fromDate));
        listReq.input("fromDate", sql.DateTime, new Date(fromDate));
    }

    if (toDate) {
        conditions.push("o.createdAt <= @toDate");
        countReq.input("toDate", sql.DateTime, new Date(toDate));
        listReq.input("toDate", sql.DateTime, new Date(toDate));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const allowedSortFields = {
        createdAt: "o.createdAt",
        total: "o.total",
        total_quantity: "o.total_quantity",
        status: "o.status",
        customer_name: "u.full_name",
        id: "o.id"
    };
    const orderCol = allowedSortFields[sortBy] || "o.createdAt";
    const dir = String(sortOrder).toUpperCase() === "ASC" ? "ASC" : "DESC";

    const countQuery = `
        SELECT COUNT(*) AS total 
        FROM dbo.orders o
        LEFT JOIN dbo.Users u ON o.user_id = u.id
        ${whereClause}
    `;
    const countResult = await countReq.query(countQuery);
    const total = countResult.recordset[0].total;

    listReq.input("offset", sql.Int, offset);
    listReq.input("limit", sql.Int, safeLimit);

    const listQuery = `
        SELECT 
            o.id,
            o.user_id,
            o.branch_id,
            o.inventory_branch_id,
            orderBranch.name AS current_branch_name,
            orderBranch.code AS current_branch_code,
            orderBranch.address AS current_branch_address,
            orderBranch.phone AS current_branch_phone,
            o.total,
            o.total_quantity,
            o.status,
            o.pay_url,
            o.discount,
            o.shipping_discount,
            o.payment_method,
            o.ghn_info,
            o.ghn_response,
            o.ghn_code,
            o.ghn_fee,
            o.createdAt,
            o.updatedAt,
            u.full_name AS customer_name,
            u.email AS customer_email,
            u.phone_number AS customer_phone,
            currentAssignment.id AS assignment_id,
            currentAssignment.shipper_id AS assignment_shipper_id,
             currentAssignment.status AS assignment_status,
             currentAssignment.isActive AS assignment_is_active,
             currentAssignment.note AS assignment_note,
             currentAssignment.completion_note AS assignment_completion_note,
             currentAssignment.rejectionReason AS assignment_rejection_reason,
            currentAssignment.cancellationReason AS assignment_cancellation_reason,
            assignmentShipper.full_name AS assignment_shipper_name,
            assignmentShipper.email AS assignment_shipper_email
        FROM dbo.orders o
        LEFT JOIN dbo.Users u ON o.user_id = u.id
        LEFT JOIN dbo.branches AS orderBranch ON orderBranch.id = o.branch_id
        OUTER APPLY (
             SELECT TOP 1 oa.id, oa.shipper_id, oa.status, oa.isActive, oa.rejectionReason, oa.cancellationReason, oa.note, oa.completion_note
            FROM dbo.order_assignments oa
            WHERE oa.order_id = o.id
            ORDER BY oa.createdAt DESC, oa.id DESC
        ) currentAssignment
        LEFT JOIN dbo.Users assignmentShipper ON assignmentShipper.id = currentAssignment.shipper_id
        ${whereClause}
        ORDER BY ${orderCol} ${dir}
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `;
    const listResult = await listReq.query(listQuery);

    return {
        orders: listResult.recordset,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit)
    };
}

module.exports = {
    create,
    createWithItems,
    findById,
    findNonterminalByBranchId,
    findByUserId,
    findForEmployee,
    findAllForAdmin,
    updateStatus,
    updatePaymentUrl,
    updatePaymentSuccess,
    recordPaymentFailure,
    handleOrderWriteError
};
