const flashSaleService = require("../services/flashSaleService");
const auditLogService = require("../services/auditLogService");

async function list(req, res) {
    res.json({ flashSales: await flashSaleService.list() });
}

async function create(req, res) {
    const sale = await flashSaleService.create(req.body);
    await auditLogService.recordBestEffort(req, {
        action: "CREATE_FLASH_SALE",
        entityType: "FLASH_SALE",
        entityId: sale.id,
        afterData: sale,
    });
    res.status(201).json(sale);
}

async function changeStatus(req, res) {
    const sale = await flashSaleService.changeStatus(req.params.id, req.body.isDeleted);
    await auditLogService.recordBestEffort(req, {
        action: sale.is_deleted ? "HIDE_FLASH_SALE" : "RESTORE_FLASH_SALE",
        entityType: "FLASH_SALE",
        entityId: sale.id,
        afterData: sale,
    });
    res.json(sale);
}

module.exports = { list, create, changeStatus };
