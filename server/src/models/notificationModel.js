const { sql, connectDB } = require("../config/connectDB");

function parseMetadata(value) {
    if (value === null || value === undefined) return null;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function mapNotification(row) {
    if (!row) return null;
    return {
        id: row.id,
        userId: row.user_id,
        type: row.type,
        category: row.category,
        title: row.title,
        body: row.body,
        metadata: parseMetadata(row.metadata),
        isRead: Boolean(row.is_read),
        readAt: row.read_at,
        createdAt: row.created_at
    };
}

function isUniqueViolation(error) {
    return Boolean(error) && (error.number === 2601 || error.number === 2627);
}

async function createNotification({
    userId,
    type,
    category,
    title,
    body,
    metadata = null,
    dedupeKey = null
}) {
    const pool = await connectDB();
    try {
        const result = await pool.request()
            .input("userId", sql.Char(36), userId)
            .input("type", sql.VarChar(40), type)
            .input("category", sql.VarChar(20), category)
            .input("title", sql.NVarChar(200), title)
            .input("body", sql.NVarChar(500), body)
            .input("metadata", sql.NVarChar(sql.MAX), metadata === null ? null : JSON.stringify(metadata))
            .input("dedupeKey", sql.VarChar(120), dedupeKey)
            .query(`INSERT INTO dbo.Notifications (
                        user_id,
                        type,
                        category,
                        title,
                        body,
                        metadata,
                        dedupe_key
                    )
                    OUTPUT INSERTED.*
                    VALUES (
                        @userId,
                        @type,
                        @category,
                        @title,
                        @body,
                        @metadata,
                        @dedupeKey
                    )`);
        return { created: true, notification: mapNotification(result.recordset[0]) };
    } catch (error) {
        if (isUniqueViolation(error)) {
            return { created: false, notification: null };
        }
        throw error;
    }
}

async function findByUserId(userId, { page = 1, limit = 10 } = {}) {
    const pool = await connectDB();
    const countResult = await pool.request()
        .input("userId", sql.Char(36), userId)
        .query("SELECT COUNT_BIG(1) AS total FROM dbo.Notifications WHERE user_id = @userId");

    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .input("offset", sql.Int, (page - 1) * limit)
        .input("limit", sql.Int, limit)
        .query(`SELECT
                    n.id,
                    n.user_id,
                    n.type,
                    n.category,
                    n.title,
                    n.body,
                    n.metadata,
                    n.is_read,
                    n.read_at,
                    n.created_at
                FROM dbo.Notifications AS n
                WHERE n.user_id = @userId
                ORDER BY n.created_at DESC, n.id DESC
                OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);

    return {
        notifications: result.recordset.map(mapNotification),
        total: Number(countResult.recordset[0]?.total || 0)
    };
}

async function countUnreadByUserId(userId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .query(`SELECT COUNT_BIG(1) AS unreadCount
                FROM dbo.Notifications
                WHERE user_id = @userId
                  AND is_read = 0`);
    return Number(result.recordset[0]?.unreadCount || 0);
}

async function markAsRead(id, userId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("id", sql.Int, id)
        .input("userId", sql.Char(36), userId)
        .query(`UPDATE dbo.Notifications
                SET is_read = 1,
                    read_at = CASE WHEN is_read = 0 THEN SYSUTCDATETIME() ELSE read_at END
                OUTPUT INSERTED.*
                WHERE id = @id AND user_id = @userId`);
    return mapNotification(result.recordset[0]);
}

async function markAllAsRead(userId) {
    const pool = await connectDB();
    const readAt = new Date();
    const result = await pool.request()
        .input("userId", sql.Char(36), userId)
        .input("readAt", sql.DateTime2, readAt)
        .query(`UPDATE dbo.Notifications
                SET is_read = 1,
                    read_at = @readAt
                WHERE user_id = @userId AND is_read = 0`);
    return {
        updatedCount: result.rowsAffected[0] || 0,
        readAt
    };
}

module.exports = {
    createNotification,
    findByUserId,
    countUnreadByUserId,
    markAsRead,
    markAllAsRead
};
