const { sql, connectDB } = require("../config/connectDB");

async function createRequest(executor = null) {
    if (executor) return new sql.Request(executor);
    const pool = await connectDB();
    return pool.request();
}

const messageSelectBody = `msg.id,
                    msg.conversation_id AS conversationId,
                    msg.sender_id AS senderId,
                    sender.full_name AS senderName,
                    sender.role AS senderRole,
                    msg.content,
                    msg.image_url AS imageUrl,
                    msg.client_message_id AS clientMessageId,
                    msg.created_at AS createdAt
                FROM dbo.Messages AS msg
                LEFT JOIN dbo.Users AS sender ON sender.id = msg.sender_id`;

function lockHint(lockMode) {
    if (lockMode === "update") return " WITH (UPDLOCK, HOLDLOCK)";
    if (lockMode === "shared") return " WITH (HOLDLOCK)";
    return "";
}

function accessPredicate(role, lockMode = "none") {
    const userHint = lockHint(lockMode);
    const currentUser = `EXISTS (
        SELECT 1
        FROM dbo.Users AS actor_user${userHint}
        WHERE actor_user.id = @userId
          AND actor_user.role = @role
          AND actor_user.isDelete = 0
          AND actor_user.isVerified = 1
          AND (
              @role NOT IN ('Employee', 'Manager')
              OR (
                  actor_user.branch_id = @branchId
                  AND EXISTS (
                      SELECT 1
                      FROM dbo.branches AS current_branch
                      WHERE current_branch.id = @branchId
                        AND current_branch.isDelete = 0
                        AND (@role <> 'Employee' OR current_branch.is_active = 1)
                  )
              )
          )
    )`;

    const directPair = (conversationType, peerRole, sameBranch) => `
        (
            c.conversation_type = '${conversationType}'
            AND EXISTS (
                SELECT 1
                FROM dbo.ConversationMembers AS mine
                INNER JOIN dbo.ConversationMembers AS theirs
                    ON theirs.conversation_id = mine.conversation_id
                   AND theirs.user_id <> mine.user_id
                INNER JOIN dbo.Users AS peer${userHint}
                    ON peer.id = theirs.user_id
                WHERE mine.conversation_id = c.id
                  AND mine.user_id = @userId
                  AND (
                      (mine.user_id = c.direct_user_one_id AND theirs.user_id = c.direct_user_two_id)
                      OR (mine.user_id = c.direct_user_two_id AND theirs.user_id = c.direct_user_one_id)
                  )
                  AND peer.role = '${peerRole}'
                  AND peer.isDelete = 0
                  AND peer.isVerified = 1
                  ${sameBranch ? `AND peer.branch_id = @branchId
                  AND EXISTS (
                      SELECT 1
                      FROM dbo.branches AS peer_branch
                      WHERE peer_branch.id = @branchId
                        AND peer_branch.isDelete = 0
                  )` : ""}
                  AND (
                      SELECT COUNT_BIG(1)
                      FROM dbo.ConversationMembers AS member_count
                      WHERE member_count.conversation_id = c.id
                  ) = 2
            )
        )`;

    const groupMember = `
        (
            c.conversation_type = 'GROUP'
            AND EXISTS (
                SELECT 1
                FROM dbo.ConversationMembers AS my_group_member
                WHERE my_group_member.conversation_id = c.id
                  AND my_group_member.user_id = @userId
            )
        )`;

    let conversationScope;
    if (role === "Customer") {
        conversationScope = "(c.conversation_type = 'CUSTOMER_BRANCH' AND c.customer_id = @userId)";
    } else if (role === "Employee") {
        conversationScope = `(
            (c.conversation_type = 'CUSTOMER_BRANCH'
                AND c.branch_id = @branchId
                AND EXISTS (
                    SELECT 1 FROM dbo.branches AS current_branch
                    WHERE current_branch.id = @branchId AND current_branch.isDelete = 0
                ))
            OR ${directPair("EMPLOYEE_MANAGER", "Manager", true)}
            OR ${directPair("ADMIN_EMPLOYEE", "Admin", false)}
            OR ${groupMember}
        )`;
    } else if (role === "Manager") {
        conversationScope = `(
            ${directPair("EMPLOYEE_MANAGER", "Employee", true)}
            OR ${directPair("ADMIN_MANAGER", "Admin", false)}
            OR ${groupMember}
        )`;
    } else if (role === "Admin") {
        conversationScope = `(
            ${directPair("ADMIN_MANAGER", "Manager", false)}
            OR ${directPair("ADMIN_EMPLOYEE", "Employee", false)}
            OR ${groupMember}
        )`;
    } else {
        conversationScope = "1 = 0";
    }

    return `(${currentUser}) AND (${conversationScope})`;
}

async function getUserContext(userId, executor = null, lockMode = "none") {
    const request = await createRequest(executor);
    const hint = lockHint(lockMode);
    const result = await request
        .input("userId", sql.Char(36), userId)
        .query(`SELECT TOP 1
                    u.id,
                    u.role,
                    u.full_name AS fullName,
                    u.branch_id AS branchId,
                    u.isDelete,
                    u.isVerified,
                    branch.isDelete AS branchIsDeleted,
                    branch.is_active AS branchIsActive
                FROM dbo.Users AS u${hint}
                LEFT JOIN dbo.branches AS branch ON branch.id = u.branch_id
                WHERE u.id = @userId`);
    return result.recordset[0] || null;
}

async function listBranchManagers(branchId) {
    const request = await createRequest();
    const result = await request
        .input("branchId", sql.Int, branchId)
        .query(`SELECT id, full_name AS fullName, role
                FROM dbo.Users
                WHERE role = 'Manager'
                  AND branch_id = @branchId
                  AND isDelete = 0
                  AND isVerified = 1
                  AND EXISTS (
                      SELECT 1
                      FROM dbo.branches AS current_branch
                      WHERE current_branch.id = @branchId
                        AND current_branch.isDelete = 0
                        AND current_branch.is_active = 1
                  )
                ORDER BY full_name ASC, id ASC`);
    return result.recordset;
}

async function listChatAdmins() {
    const request = await createRequest();
    const result = await request.query(`SELECT id, full_name AS fullName, role
                                        FROM dbo.Users
                                        WHERE role = 'Admin'
                                          AND isDelete = 0
                                          AND isVerified = 1
                                        ORDER BY full_name ASC, id ASC`);
    return result.recordset;
}

async function listChatContacts(excludeUserId, roles = []) {
    if (!Array.isArray(roles) || roles.length === 0) return [];
    const request = await createRequest();
    request.input("excludeUserId", sql.Char(36), excludeUserId);
    const roleParams = roles.map((role, index) => {
        const paramName = `contactRole${index}`;
        request.input(paramName, sql.VarChar(20), role);
        return `@${paramName}`;
    });
    const result = await request.query(`SELECT id, full_name AS fullName, role, branch_id AS branchId, avatar
                                        FROM dbo.Users
                                        WHERE role IN (${roleParams.join(", ")})
                                          AND id <> @excludeUserId
                                          AND isDelete = 0
                                          AND isVerified = 1
                                        ORDER BY full_name ASC, id ASC`);
    return result.recordset;
}

async function getBranch(branchId, executor = null, {
    includeDeleted = false,
    lockRow = false
} = {}) {
    const request = await createRequest(executor);
    const hint = lockRow ? " WITH (HOLDLOCK)" : "";
    const deletedClause = includeDeleted ? "" : "AND isDelete = 0";
    const result = await request
        .input("branchId", sql.Int, branchId)
        .query(`SELECT TOP 1 id, is_active AS isActive, isDelete
                FROM dbo.branches${hint}
                WHERE id = @branchId
                  ${deletedClause}`);
    return result.recordset[0] || null;
}

async function findCustomerBranchConversation(customerId, branchId, executor = null) {
    const request = await createRequest(executor);
    const result = await request
        .input("customerId", sql.Char(36), customerId)
        .input("branchId", sql.Int, branchId)
        .query(`SELECT TOP 1
                    id,
                    conversation_type AS conversationType,
                    branch_id AS branchId,
                    customer_id AS customerId,
                    created_at AS createdAt,
                    updated_at AS updatedAt
                FROM dbo.Conversations
                WHERE conversation_type = 'CUSTOMER_BRANCH'
                  AND customer_id = @customerId
                  AND branch_id = @branchId`);
    return result.recordset[0] || null;
}

async function findDirectConversation(conversationType, userOneId, userTwoId, executor = null) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationType", sql.VarChar(24), conversationType)
        .input("userOneId", sql.Char(36), userOneId)
        .input("userTwoId", sql.Char(36), userTwoId)
        .query(`SELECT TOP 1
                    id,
                    conversation_type AS conversationType,
                    branch_id AS branchId,
                    created_at AS createdAt,
                    updated_at AS updatedAt,
                    direct_user_one_id AS directUserOneId,
                    direct_user_two_id AS directUserTwoId
                FROM dbo.Conversations
                WHERE conversation_type = @conversationType
                  AND direct_user_one_id = @userOneId
                  AND direct_user_two_id = @userTwoId`);
    return result.recordset[0] || null;
}

async function createConversation({
    conversationType,
    branchId = null,
    customerId = null,
    directUserOneId = null,
    directUserTwoId = null,
    name = null,
    createdBy = null
}, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationType", sql.VarChar(24), conversationType)
        .input("branchId", sql.Int, branchId)
        .input("customerId", sql.Char(36), customerId)
        .input("directUserOneId", sql.Char(36), directUserOneId)
        .input("directUserTwoId", sql.Char(36), directUserTwoId)
        .input("name", sql.NVarChar(120), name)
        .input("createdBy", sql.Char(36), createdBy)
        .query(`INSERT INTO dbo.Conversations (
                    conversation_type,
                    branch_id,
                    customer_id,
                    direct_user_one_id,
                    direct_user_two_id,
                    name,
                    created_by
                )
                OUTPUT
                    INSERTED.id,
                    INSERTED.conversation_type AS conversationType,
                    INSERTED.branch_id AS branchId,
                    INSERTED.customer_id AS customerId,
                    INSERTED.name AS groupName,
                    INSERTED.created_by AS createdBy,
                    INSERTED.created_at AS createdAt,
                    INSERTED.updated_at AS updatedAt,
                    INSERTED.direct_user_one_id AS directUserOneId,
                    INSERTED.direct_user_two_id AS directUserTwoId
                VALUES (
                    @conversationType,
                    @branchId,
                    @customerId,
                    @directUserOneId,
                    @directUserTwoId,
                    @name,
                    @createdBy
                )`);
    return result.recordset[0];
}

async function addMember(conversationId, userId, executor) {
    const request = await createRequest(executor);
    await request
        .input("conversationId", sql.Int, conversationId)
        .input("userId", sql.Char(36), userId)
        .query(`INSERT INTO dbo.ConversationMembers (conversation_id, user_id)
                VALUES (@conversationId, @userId)`);
}

async function addMemberIfNotExists(conversationId, userId, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .input("userId", sql.Char(36), userId)
        .query(`IF NOT EXISTS (
                    SELECT 1
                    FROM dbo.ConversationMembers WITH (UPDLOCK, HOLDLOCK)
                    WHERE conversation_id = @conversationId AND user_id = @userId
                )
                BEGIN
                    INSERT INTO dbo.ConversationMembers (conversation_id, user_id)
                    VALUES (@conversationId, @userId);
                    SELECT 1 AS added;
                END
                ELSE
                BEGIN
                    SELECT 0 AS added;
                END`);
    return Number(result.recordset[0]?.added) === 1;
}

async function findConversationMemberIds(conversationId, executor = null) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .query(`SELECT user_id AS userId
                FROM dbo.ConversationMembers
                WHERE conversation_id = @conversationId`);
    return result.recordset.map((row) => row.userId);
}

async function listConversationMembers(conversationId, executor = null) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .query(`SELECT
                    u.id,
                    u.full_name AS fullName,
                    u.role,
                    u.branch_id AS branchId,
                    u.avatar
                FROM dbo.ConversationMembers AS cm
                INNER JOIN dbo.Users AS u ON u.id = cm.user_id
                WHERE cm.conversation_id = @conversationId
                  AND u.isDelete = 0
                ORDER BY
                    CASE u.role
                        WHEN 'Admin' THEN 1
                        WHEN 'Manager' THEN 2
                        WHEN 'Employee' THEN 3
                        ELSE 4
                    END,
                    u.full_name ASC,
                    u.id ASC`);
    return result.recordset;
}

async function listConversations(user, { page, limit }) {
    const request = await createRequest();
    const result = await request
        .input("userId", sql.Char(36), user.id)
        .input("role", sql.VarChar(20), user.role)
        .input("branchId", sql.Int, user.branchId)
        .input("offset", sql.Int, (page - 1) * limit)
        .input("take", sql.Int, limit + 1)
        .query(`SELECT
                    c.id,
                    c.conversation_type AS conversationType,
                    c.branch_id AS branchId,
                    c.customer_id AS customerId,
                    c.name AS groupName,
                    c.created_by AS createdBy,
                    c.created_at AS createdAt,
                    c.updated_at AS updatedAt,
                    c.direct_user_one_id AS directUserOneId,
                    c.direct_user_two_id AS directUserTwoId,
                    branch.name AS branchName,
                    branch.code AS branchCode,
                    customer.full_name AS customerName,
                    CASE
                        WHEN @role = 'Employee' AND c.conversation_type = 'CUSTOMER_BRANCH'
                        THEN customer.avatar
                        ELSE NULL
                    END AS customerAvatar,
                    peer.id AS peerUserId,
                    peer.full_name AS peerName,
                    peer.role AS peerRole,
                    CASE
                        WHEN @role IN ('Employee', 'Manager', 'Admin')
                             AND c.conversation_type IN ('EMPLOYEE_MANAGER', 'ADMIN_MANAGER', 'ADMIN_EMPLOYEE')
                        THEN peer.avatar
                        ELSE NULL
                    END AS peerAvatar,
                    ISNULL(CAST(member_stats.memberCount AS INT), 0) AS memberCount,
                    last_msg.lastMessageContent,
                    last_msg.lastMessageImageUrl,
                    last_msg.lastMessageSenderId,
                    last_msg.lastMessageCreatedAt,
                    ISNULL(CAST(unread_stats.unreadCount AS INT), 0) AS unreadCount
                FROM dbo.Conversations AS c
                LEFT JOIN dbo.ConversationMembers AS my_member
                    ON my_member.conversation_id = c.id
                   AND my_member.user_id = @userId
                OUTER APPLY (
                    SELECT COUNT_BIG(1) AS memberCount
                    FROM dbo.ConversationMembers AS cm_count
                    WHERE cm_count.conversation_id = c.id
                      AND c.conversation_type = 'GROUP'
                ) AS member_stats
                OUTER APPLY (
                    SELECT TOP 1
                        lm.content AS lastMessageContent,
                        lm.image_url AS lastMessageImageUrl,
                        lm.sender_id AS lastMessageSenderId,
                        lm.created_at AS lastMessageCreatedAt
                    FROM dbo.Messages AS lm
                    WHERE lm.conversation_id = c.id
                    ORDER BY lm.id DESC
                ) AS last_msg
                OUTER APPLY (
                    SELECT COUNT_BIG(1) AS unreadCount
                    FROM dbo.Messages AS um
                    WHERE um.conversation_id = c.id
                      AND um.sender_id <> @userId
                      AND (
                          my_member.last_read_at IS NULL
                          OR um.created_at > my_member.last_read_at
                      )
                ) AS unread_stats
                LEFT JOIN dbo.branches AS branch ON branch.id = c.branch_id
                LEFT JOIN dbo.Users AS customer ON customer.id = c.customer_id
                LEFT JOIN dbo.Users AS peer
                    ON peer.id = CASE
                        WHEN @userId = c.direct_user_one_id THEN c.direct_user_two_id
                        ELSE c.direct_user_one_id
                    END
                WHERE ${accessPredicate(user.role)}
                ORDER BY c.updated_at DESC, c.id DESC
                OFFSET @offset ROWS FETCH NEXT @take ROWS ONLY`);
    return result.recordset;
}

async function findAccessibleConversation(user, conversationId, executor, lockMode = "none") {
    const request = await createRequest(executor);
    const conversationHint = lockHint(lockMode);
    const branchHint = lockMode === "none" ? "" : " WITH (HOLDLOCK)";
    const result = await request
        .input("userId", sql.Char(36), user.id)
        .input("role", sql.VarChar(20), user.role)
        .input("branchId", sql.Int, user.branchId)
        .input("conversationId", sql.Int, conversationId)
        .query(`SELECT TOP 1
                    c.id,
                    c.conversation_type AS conversationType,
                    c.branch_id AS branchId,
                    c.customer_id AS customerId,
                    c.name AS groupName,
                    c.created_by AS createdBy,
                    c.direct_user_one_id AS directUserOneId,
                    c.direct_user_two_id AS directUserTwoId,
                    c.created_at AS createdAt,
                    c.updated_at AS updatedAt,
                    branch.is_active AS branchIsActive,
                    branch.isDelete AS branchIsDeleted
                FROM dbo.Conversations AS c${conversationHint}
                LEFT JOIN dbo.branches AS branch${branchHint} ON branch.id = c.branch_id
                WHERE c.id = @conversationId
                  AND ${accessPredicate(user.role, lockMode)}`);
    return result.recordset[0] || null;
}

async function listMessages(conversationId, { beforeId, limit }, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .input("beforeId", sql.Int, beforeId ?? null)
        .input("take", sql.Int, limit + 1)
        .query(`SELECT TOP (@take)
                    ${messageSelectBody}
                WHERE msg.conversation_id = @conversationId
                  AND (@beforeId IS NULL OR msg.id < @beforeId)
                ORDER BY msg.id DESC`);
    return result.recordset;
}

async function findMessageByClientId(conversationId, senderId, clientMessageId, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .input("senderId", sql.Char(36), senderId)
        .input("clientMessageId", sql.UniqueIdentifier, clientMessageId)
        .query(`SELECT TOP 1
                    ${messageSelectBody}
                WHERE msg.conversation_id = @conversationId
                  AND msg.sender_id = @senderId
                  AND msg.client_message_id = @clientMessageId`);
    return result.recordset[0] || null;
}

async function createMessage({ conversationId, senderId, content, imageUrl = null, clientMessageId }, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .input("senderId", sql.Char(36), senderId)
        .input("content", sql.NVarChar(2000), content)
        .input("imageUrl", sql.NVarChar(255), imageUrl)
        .input("clientMessageId", sql.UniqueIdentifier, clientMessageId)
        .query(`INSERT INTO dbo.Messages (
                    conversation_id,
                    sender_id,
                    content,
                    image_url,
                    client_message_id
                )
                VALUES (@conversationId, @senderId, @content, @imageUrl, @clientMessageId);

                SELECT TOP 1
                    ${messageSelectBody}
                WHERE msg.conversation_id = @conversationId
                  AND msg.sender_id = @senderId
                  AND msg.client_message_id = @clientMessageId`);
    return result.recordset[0];
}

async function touchConversation(conversationId, executor) {
    const request = await createRequest(executor);
    await request
        .input("conversationId", sql.Int, conversationId)
        .query("UPDATE dbo.Conversations SET updated_at = SYSUTCDATETIME() WHERE id = @conversationId");
}

async function updateLastRead(conversationId, userId, executor) {
    const request = await createRequest(executor);
    const result = await request
        .input("conversationId", sql.Int, conversationId)
        .input("userId", sql.Char(36), userId)
        .query(`IF EXISTS (
                    SELECT 1
                    FROM dbo.ConversationMembers WITH (UPDLOCK, HOLDLOCK)
                    WHERE conversation_id = @conversationId AND user_id = @userId
                )
                BEGIN
                    UPDATE dbo.ConversationMembers
                    SET last_read_at = SYSUTCDATETIME()
                    WHERE conversation_id = @conversationId AND user_id = @userId;
                END
                ELSE
                BEGIN
                    INSERT INTO dbo.ConversationMembers (conversation_id, user_id, last_read_at)
                    VALUES (@conversationId, @userId, SYSUTCDATETIME());
                END

                SELECT last_read_at AS lastReadAt
                FROM dbo.ConversationMembers
                WHERE conversation_id = @conversationId AND user_id = @userId`);
    return result.recordset[0]?.lastReadAt || null;
}

function isUniqueViolation(error) {
    return error && (error.number === 2601 || error.number === 2627);
}

module.exports = {
    getUserContext,
    listBranchManagers,
    listChatAdmins,
    listChatContacts,
    getBranch,
    findCustomerBranchConversation,
    findDirectConversation,
    createConversation,
    addMember,
    addMemberIfNotExists,
    findConversationMemberIds,
    listConversationMembers,
    listConversations,
    findAccessibleConversation,
    listMessages,
    findMessageByClientId,
    createMessage,
    touchConversation,
    updateLastRead,
    isUniqueViolation
};
