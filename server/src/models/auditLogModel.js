const { sql, connectDB } = require("../config/connectDB");

const auditColumns = "id, actor_user_id, action, entity_type, entity_id, before_data, after_data, ip_address, user_agent, createdAt";

function serializeSnapshot(value) {
    if (value === undefined || value === null) return null;
    return JSON.stringify(value);
}

async function create({
    actorUserId = null,
    action,
    entityType,
    entityId = null,
    beforeData = null,
    afterData = null,
    ipAddress = null,
    userAgent = null,
}, executor = null) {
    const db = executor || await connectDB();
    const request = new sql.Request(db);
    request
        .input("actor_user_id", sql.Char(36), actorUserId)
        .input("action", sql.VarChar(80), action)
        .input("entity_type", sql.VarChar(80), entityType)
        .input("entity_id", sql.VarChar(100), entityId === null ? null : String(entityId))
        .input("before_data", sql.NVarChar(sql.MAX), serializeSnapshot(beforeData))
        .input("after_data", sql.NVarChar(sql.MAX), serializeSnapshot(afterData))
        .input("ip_address", sql.VarChar(45), ipAddress)
        .input("user_agent", sql.NVarChar(512), userAgent);

    const result = await request.query(`
        INSERT INTO dbo.admin_audit_logs
            (actor_user_id, action, entity_type, entity_id, before_data, after_data, ip_address, user_agent)
        OUTPUT ${auditColumns.split(", ").map((column) => `INSERTED.${column}`).join(", ")}
        VALUES
            (@actor_user_id, @action, @entity_type, @entity_id, @before_data, @after_data, @ip_address, @user_agent)
    `);
    return result.recordset[0];
}

async function findAll({ page = 1, limit = 20, actorUserId, action, entityType, entityId, from, to } = {}) {
    const db = await connectDB();
    const request = new sql.Request(db);
    const conditions = [];
    request.input("offset", sql.Int, (page - 1) * limit).input("limit", sql.Int, limit);

    if (actorUserId) {
        conditions.push("l.actor_user_id = @filter_actor_user_id");
        request.input("filter_actor_user_id", sql.Char(36), actorUserId);
    }
    if (action) {
        conditions.push("l.action = @filter_action");
        request.input("filter_action", sql.VarChar(80), action);
    }
    if (entityType) {
        conditions.push("l.entity_type = @filter_entity_type");
        request.input("filter_entity_type", sql.VarChar(80), entityType);
    }
    if (entityId) {
        conditions.push("l.entity_id = @filter_entity_id");
        request.input("filter_entity_id", sql.VarChar(100), entityId);
    }
    if (from) {
        conditions.push("l.createdAt >= @filter_from");
        request.input("filter_from", sql.DateTime2, from);
    }
    if (to) {
        conditions.push("l.createdAt < DATEADD(day, 1, @filter_to)");
        request.input("filter_to", sql.DateTime2, to);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await request.query(`
        SELECT ${auditColumns.split(", ").map((column) => `l.${column}`).join(", ")},
               u.username AS actor_username,
               u.full_name AS actor_full_name
        FROM dbo.admin_audit_logs l
        LEFT JOIN dbo.Users u ON u.id = l.actor_user_id
        ${whereClause}
        ORDER BY l.createdAt DESC, l.id DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
        SELECT COUNT_BIG(1) AS total
        FROM dbo.admin_audit_logs l
        ${whereClause};
    `);

    return {
        rows: result.recordsets[0],
        total: Number(result.recordsets[1][0]?.total || 0),
    };
}

module.exports = { create, findAll, serializeSnapshot };
