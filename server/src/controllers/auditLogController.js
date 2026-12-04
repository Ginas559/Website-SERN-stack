const auditLogService = require("../services/auditLogService");

async function getAll(req, res, next) {
    try {
        const result = await auditLogService.getAdminAuditLogs(req.query);
        return res.status(200).json(result);
    } catch (error) {
        return next(error);
    }
}

module.exports = { getAll };
