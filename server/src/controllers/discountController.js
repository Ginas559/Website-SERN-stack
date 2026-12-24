const discountService = require("../services/discountService");
const auditLogService = require("../services/auditLogService");

function discountSnapshot(discount) {
    if (!discount) return null;
    return {
        id: discount.id,
        code: discount.code,
        discount_type: discount.discount_type,
        promotion_scope: discount.promotion_scope,
        value: discount.value,
        maxDiscountValue: discount.maxDiscountValue,
        minimumOrderValue: discount.minimumOrderValue,
        description: discount.description,
        quantity: discount.quantity,
        usedCount: discount.usedCount,
        isDelete: discount.isDelete,
        startDate: discount.startDate,
        expiredAt: discount.expiredAt,
        createdAt: discount.createdAt,
        updatedAt: discount.updatedAt,
    };
}

async function getActiveDiscounts(req, res) {
    const { page, limit, search } = req.query;
    const result = await discountService.getActiveDiscounts({ page, limit, search });
    res.json(result);
}

async function getById(req, res) {
    const discount = await discountService.getDiscountById(req.params.id);
    res.json(discount);
}

async function getByCode(req, res) {
    const discount = await discountService.getDiscountByCode(req.params.code);
    res.json(discount);
}

async function validateAndCalculate(req, res) {
    const { code, subtotal, shippingFee } = req.body;
    const result = await discountService.validateAndCalculatePromotion({ code, subtotal, shippingFee });
    res.json(result);
}

async function adminCreate(req, res) {
    const discount = await discountService.createDiscount(req.body);
    await auditLogService.recordBestEffort(req, {
        action: "CREATE_DISCOUNT",
        entityType: "DISCOUNT",
        entityId: discount.id,
        afterData: discountSnapshot(discount),
    });
    res.status(201).json(discount);
}

async function adminUpdate(req, res) {
    const beforeDiscount = await discountService.getAdminDiscountById(req.params.id);
    const discount = await discountService.updateDiscount(req.params.id, req.body);
    await auditLogService.recordBestEffort(req, {
        action: "UPDATE_DISCOUNT",
        entityType: "DISCOUNT",
        entityId: discount.id,
        beforeData: discountSnapshot(beforeDiscount),
        afterData: discountSnapshot(discount),
    });
    res.json(discount);
}

async function adminChangeStatus(req, res) {
    const result = await discountService.changeDiscountStatus(
        req.params.id,
        req.body.isDelete,
        req
    );
    res.json(result);
}

async function adminGetAll(req, res) {
    const result = await discountService.getAdminDiscounts(req.query);
    res.json(result);
}

async function adminGetById(req, res) {
    const discount = await discountService.getAdminDiscountById(req.params.id);
    res.json(discount);
}

module.exports = {
    discountSnapshot,
    getActiveDiscounts,
    getById,
    getByCode,
    validateAndCalculate,
    adminCreate,
    adminUpdate,
    adminChangeStatus,
    adminGetAll,
    adminGetById,
};