const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");
const chatModel = require("../models/chatModel");
const userModel = require("../models/userModel");
const cloudinaryService = require("./cloudinaryService");
const { assertChatRole } = require("./chatPolicy");
const { validateChatMessageContent } = require("../utils/chatMessageContent");

const DIRECT_CONVERSATION_TYPES = new Set(["EMPLOYEE_MANAGER", "ADMIN_MANAGER", "ADMIN_EMPLOYEE"]);
const STAFF_NOTIFICATION_ROLES = new Set(["Employee", "Manager", "Admin"]);
const GROUP_ALLOWED_CREATOR_ROLES = new Set(["Admin", "Manager"]);
const ALLOWED_CONTACT_ROLES_BY_ACTOR = Object.freeze({
    Admin: ["Manager", "Employee"],
    Manager: ["Admin", "Employee"],
    Employee: ["Admin", "Manager"]
});
const ALLOWED_GROUP_MEMBER_ROLES_BY_ACTOR = Object.freeze({
    Admin: new Set(["Manager", "Employee"]),
    Manager: new Set(["Admin", "Employee"])
});

function assertActiveUser(user) {
    if (!user || Number(user.isDelete) !== 0 || Number(user.isVerified) !== 1) {
        throw new AppError("Tài khoản không đủ điều kiện sử dụng Chat.", 403);
    }
}

function assertStaffBranch(user) {
    if ((user.role === "Employee" || user.role === "Manager")
        && (!Number.isInteger(Number(user.branchId)) || Number(user.branchId) <= 0
            || Number(user.branchIsDeleted) !== 0
            || (user.role === "Employee" && Number(user.branchIsActive) !== 1))) {
        throw new AppError("Tài khoản nhân viên chưa được gán vào chi nhánh hợp lệ.", 403);
    }
}

async function loadUser(userId, executor = null, lockMode = "none") {
    const user = await chatModel.getUserContext(userId, executor, lockMode);
    assertActiveUser(user);
    assertChatRole(user.role);
    assertStaffBranch(user);
    return user;
}

async function withTransaction(operation) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const result = await operation(transaction);
        await transaction.commit();
        return result;
    } catch (error) {
        try {
            await transaction.rollback();
        } catch (rollbackError) {
            rollbackError.cause = error;
            throw rollbackError;
        }
        throw error;
    }
}

function canonicalPair(firstId, secondId) {
    return [String(firstId).toLowerCase(), String(secondId).toLowerCase()]
        .sort((first, second) => first.localeCompare(second));
}

function resolveDirectType(first, second) {
    const roles = new Set([first.role, second.role]);
    if (roles.size !== 2) {
        throw new AppError("Chỉ cho phép Employee–Manager hoặc Admin–Manager chat trực tiếp.", 403);
    }

    if (roles.has("Employee") && roles.has("Manager")) {
        if (Number(first.branchId) !== Number(second.branchId)
            || Number(first.branchIsDeleted) !== 0
            || Number(second.branchIsDeleted) !== 0) {
            throw new AppError("Employee và Manager phải thuộc cùng chi nhánh hợp lệ.", 403);
        }
        return "EMPLOYEE_MANAGER";
    }

    if (roles.has("Admin") && roles.has("Manager")) {
        return "ADMIN_MANAGER";
    }

    if (roles.has("Admin") && roles.has("Employee")) {
        return "ADMIN_EMPLOYEE";
    }

    throw new AppError("Chỉ cho phép Employee–Manager, Admin–Manager hoặc Admin–Employee chat trực tiếp.", 403);
}

function assertSameMessage(existing, content, hasImage = false) {
    if (existing.content !== content
        || Boolean(existing.imageUrl) !== Boolean(hasImage)) {
        throw new AppError("clientMessageId đã được dùng cho nội dung khác.", 409, undefined, {
            code: "CHAT_IDEMPOTENCY_CONFLICT"
        });
    }
}

function addSenderDetails(message, user) {
    return {
        ...message,
        senderName: message.senderName || user.fullName || null,
        senderRole: message.senderRole || user.role
    };
}

function projectMessageForRole(message, role) {
    if (role !== "Customer" || message.senderRole === "Customer") {
        return message;
    }

    const visibleMessage = { ...message };
    delete visibleMessage.senderUsername;
    return { ...visibleMessage, senderName: null };
}

function normalizeRecipientIds(ids, senderId) {
    const normalizedSender = typeof senderId === "string" ? senderId.trim().toLowerCase() : "";
    const seen = new Set();
    const recipients = [];

    for (const id of Array.isArray(ids) ? ids : []) {
        if (typeof id !== "string") continue;

        const normalized = id.trim();
        const key = normalized.toLowerCase();
        if (!normalized || key === normalizedSender || seen.has(key)) continue;

        seen.add(key);
        recipients.push(normalized);
    }

    return recipients;
}

async function getNotificationRecipientsForMessage(user, conversation) {
    if (!user || !conversation) return [];

    if (conversation.conversationType === "CUSTOMER_BRANCH") {
        if (user.role === "Customer") {
            const branchId = conversation.branchId;
            if (branchId === null || branchId === undefined) return [];

            return normalizeRecipientIds(
                await userModel.findEmployeeIdsByBranch(branchId),
                user.id
            );
        }

        if (STAFF_NOTIFICATION_ROLES.has(user.role)) {
            return normalizeRecipientIds([conversation.customerId], user.id);
        }

        return [];
    }

    if (DIRECT_CONVERSATION_TYPES.has(conversation.conversationType)) {
        return normalizeRecipientIds(
            [conversation.directUserOneId, conversation.directUserTwoId],
            user.id
        );
    }

    if (conversation.conversationType === "GROUP") {
        return normalizeRecipientIds(
            await chatModel.findConversationMemberIds(conversation.id),
            user.id
        );
    }

    return [];
}

function shouldHideSenderName(user, conversation) {
    return Boolean(conversation && user)
        && conversation.conversationType === "CUSTOMER_BRANCH"
        && user.role !== "Customer";
}

async function resolveNotificationRecipientsSafe(user, conversation) {
    try {
        return await getNotificationRecipientsForMessage(user, conversation);
    } catch (error) {
        console.error("Failed to resolve chat notification recipients:", error);
        return [];
    }
}

async function openBranchConversation(customerId, branchId) {
    try {
        return await withTransaction(async (transaction) => {
            const customer = await loadUser(customerId, transaction, "update");
            if (customer.role !== "Customer") {
                throw new AppError("Chỉ Customer được mở hội thoại tư vấn với chi nhánh.", 403);
            }

            const branch = await chatModel.getBranch(branchId, transaction, {
                includeDeleted: true,
                lockRow: true
            });
            if (!branch) {
                throw new AppError("Không tìm thấy chi nhánh.", 404);
            }

            const existing = await chatModel.findCustomerBranchConversation(customerId, branchId, transaction);
            if (existing) {
                return { conversation: existing, created: false };
            }

            if (Number(branch.isDelete) !== 0 || Number(branch.isActive) !== 1) {
                throw new AppError("Không tìm thấy chi nhánh đang hoạt động.", 404);
            }

            const conversation = await chatModel.createConversation({
                conversationType: "CUSTOMER_BRANCH",
                branchId,
                customerId
            }, transaction);
            await chatModel.addMember(conversation.id, customerId, transaction);

            return { conversation, created: true };
        });
    } catch (error) {
        if (!chatModel.isUniqueViolation(error)) throw error;

        const branch = await chatModel.getBranch(branchId, null, { includeDeleted: true });
        const existing = await chatModel.findCustomerBranchConversation(customerId, branchId);
        if (existing) return { conversation: existing, created: false };

        if (!branch || Number(branch.isDelete) !== 0 || Number(branch.isActive) !== 1) {
            throw new AppError("Không tìm thấy chi nhánh đang hoạt động.", 404);
        }

        throw error;
    }
}

async function openDirectConversation(userId, targetUserId) {
    if (String(userId).toLowerCase() === String(targetUserId).toLowerCase()) {
        throw new AppError("Không thể tạo hội thoại với chính mình.", 400);
    }

    let resolvedConversationType;

    try {
        return await withTransaction(async (transaction) => {
            const orderedIds = canonicalPair(userId, targetUserId);
            const first = await chatModel.getUserContext(orderedIds[0], transaction, "update");
            const second = await chatModel.getUserContext(orderedIds[1], transaction, "update");
            const usersById = new Map(
                [first, second]
                    .filter(Boolean)
                    .map((user) => [String(user.id).toLowerCase(), user])
            );
            const currentUser = usersById.get(String(userId).toLowerCase());
            const targetUser = usersById.get(String(targetUserId).toLowerCase());

            assertActiveUser(currentUser);
            assertActiveUser(targetUser);
            assertChatRole(currentUser.role);
            assertChatRole(targetUser.role);
            assertStaffBranch(currentUser);
            assertStaffBranch(targetUser);

            const conversationType = resolveDirectType(currentUser, targetUser);
            resolvedConversationType = conversationType;

            const [directUserOneId, directUserTwoId] = canonicalPair(currentUser.id, targetUser.id);
            const existing = await chatModel.findDirectConversation(
                conversationType,
                directUserOneId,
                directUserTwoId,
                transaction
            );
            if (existing) return { conversation: existing, created: false };

            const conversation = await chatModel.createConversation({
                conversationType,
                branchId: conversationType === "EMPLOYEE_MANAGER" ? currentUser.branchId : null,
                directUserOneId,
                directUserTwoId
            }, transaction);
            await chatModel.addMember(conversation.id, directUserOneId, transaction);
            await chatModel.addMember(conversation.id, directUserTwoId, transaction);

            return { conversation, created: true };
        });
    } catch (error) {
        if (!chatModel.isUniqueViolation(error) || !resolvedConversationType) throw error;

        const [directUserOneId, directUserTwoId] = canonicalPair(userId, targetUserId);
        const existing = await chatModel.findDirectConversation(
            resolvedConversationType,
            directUserOneId,
            directUserTwoId
        );
        if (existing) return { conversation: existing, created: false };

        throw error;
    }
}

async function listConversations(userId, { page = 1, limit = 30 } = {}) {
    const user = await loadUser(userId);
    const rows = await chatModel.listConversations(user, { page, limit });
    const hasMore = rows.length > limit;

    return {
        items: rows.slice(0, limit),
        page,
        limit,
        hasMore
    };
}

async function listBranchManagers(userId) {
    const user = await loadUser(userId);
    if (user.role !== "Employee") {
        throw new AppError("Chỉ Employee được tra cứu Manager trong chi nhánh.", 403);
    }

    return {
        items: await chatModel.listBranchManagers(user.branchId)
    };
}

async function listChatAdmins(userId) {
    const user = await loadUser(userId);
    if (user.role !== "Manager") {
        throw new AppError("Chỉ Manager được tra cứu Admin để chat.", 403);
    }

    return {
        items: await chatModel.listChatAdmins()
    };
}

async function authorizeConversationAccess(userId, conversationId) {
    return withTransaction(async (transaction) => {
        const user = await loadUser(userId, transaction, "shared");
        const conversation = await chatModel.findAccessibleConversation(
            user,
            conversationId,
            transaction,
            "shared"
        );
        if (!conversation) {
            throw new AppError("Không tìm thấy hội thoại.", 404);
        }

        return { conversationId: conversation.id };
    });
}

async function listMessages(userId, conversationId, { beforeId = null, limit = 30 } = {}) {
    return withTransaction(async (transaction) => {
        const user = await loadUser(userId, transaction, "shared");
        const conversation = await chatModel.findAccessibleConversation(
            user,
            conversationId,
            transaction,
            "shared"
        );
        if (!conversation) {
            throw new AppError("Không tìm thấy hội thoại.", 404);
        }

        const rows = await chatModel.listMessages(conversationId, { beforeId, limit }, transaction);
        const hasMore = rows.length > limit;
        const messages = rows.slice(0, limit).reverse()
            .map((message) => projectMessageForRole(message, user.role));

        return {
            messages,
            nextBeforeId: messages.length ? messages[0].id : null,
            hasMore
        };
    });
}

async function markRead(userId, conversationId) {
    return withTransaction(async (transaction) => {
        const user = await loadUser(userId, transaction, "shared");
        const conversation = await chatModel.findAccessibleConversation(
            user,
            conversationId,
            transaction,
            "shared"
        );
        if (!conversation) {
            throw new AppError("Không tìm thấy hội thoại.", 404);
        }

        const lastReadAt = await chatModel.updateLastRead(conversationId, userId, transaction);
        return { conversationId, lastReadAt };
    });
}

function assertBranchAcceptsMessages(conversation, user) {
    if (conversation.conversationType === "CUSTOMER_BRANCH"
        && user.role === "Customer"
        && (Number(conversation.branchIsActive) !== 1
            || Number(conversation.branchIsDeleted) !== 0)) {
        throw new AppError("Không thể gửi tin nhắn đến chi nhánh không hoạt động.", 409, undefined, {
            code: "CHAT_BRANCH_INACTIVE"
        });
    }
}

async function prepareMessageSend(transaction, {
    userId,
    conversationId,
    normalizedContent,
    clientMessageId,
    hasImage,
    senderRef
}) {
    const user = await loadUser(userId, transaction, "update");
    senderRef.user = user;

    const conversation = await chatModel.findAccessibleConversation(
        user,
        conversationId,
        transaction,
        "update"
    );
    if (!conversation) {
        throw new AppError("Không tìm thấy hội thoại.", 404);
    }

    const existing = await chatModel.findMessageByClientId(
        conversationId,
        userId,
        clientMessageId,
        transaction
    );
    if (existing) {
        assertSameMessage(existing, normalizedContent, hasImage);
        return {
            earlyResult: {
                message: addSenderDetails(existing, user),
                created: false
            }
        };
    }

    assertBranchAcceptsMessages(conversation, user);
    return { earlyResult: null, user, conversation };
}

async function sendInTransaction(transaction, context) {
    const prepared = await prepareMessageSend(transaction, context);
    if (prepared.earlyResult) {
        return prepared.earlyResult;
    }

    const message = await chatModel.createMessage({
        conversationId: context.conversationId,
        senderId: context.userId,
        content: context.normalizedContent,
        imageUrl: context.imageUrl,
        clientMessageId: context.clientMessageId
    }, transaction);
    await chatModel.touchConversation(context.conversationId, transaction);

    context.notificationRef.target = {
        user: prepared.user,
        conversation: prepared.conversation
    };

    return {
        message: addSenderDetails(message, prepared.user),
        created: true
    };
}

async function sendMessage(userId, conversationId, {
    content = "",
    clientMessageId,
    imageBuffer = null
}) {
    const hasImage = Boolean(imageBuffer);
    const contentValidation = validateChatMessageContent(content, { allowEmpty: hasImage });
    if (contentValidation.error) {
        throw new AppError("Nội dung tin nhắn phải từ 1 đến 2000 ký tự.", 400);
    }

    const { normalizedContent } = contentValidation;
    const senderRef = {};
    const notificationRef = {};
    const transactionContext = {
        userId,
        conversationId,
        normalizedContent,
        clientMessageId,
        hasImage,
        senderRef,
        notificationRef
    };

    let result;

    try {
        if (!imageBuffer) {
            result = await withTransaction(async (transaction) =>
                sendInTransaction(transaction, { ...transactionContext, imageUrl: null }));
        } else {
            // Xác thực trước để retry hoặc request không có quyền không upload ảnh lên Cloudinary.
            const preflight = await withTransaction(async (transaction) => (
                (await prepareMessageSend(transaction, transactionContext)).earlyResult
            ));
            if (preflight) return preflight;

            result = await cloudinaryService.persistUploadedImage(
                imageBuffer,
                `website/chat/${conversationId}`,
                async (imageUrl) => withTransaction(async (transaction) =>
                    // Kiểm tra lại quyền và idempotency trong transaction ghi để xử lý cạnh tranh.
                    sendInTransaction(transaction, { ...transactionContext, imageUrl }))
            );
        }
    } catch (error) {
        if (!chatModel.isUniqueViolation(error)) throw error;

        const existing = await chatModel.findMessageByClientId(
            conversationId,
            userId,
            clientMessageId
        );
        if (!existing) throw error;

        assertSameMessage(existing, normalizedContent, hasImage);
        const currentSender = senderRef.user || await loadUser(userId);
        return {
            message: addSenderDetails(existing, currentSender),
            created: false
        };
    }

    if (result.created && notificationRef.target) {
        const { user, conversation } = notificationRef.target;
        result.notificationRecipients = await resolveNotificationRecipientsSafe(user, conversation);
        result.notificationSenderName = shouldHideSenderName(user, conversation)
            ? null
            : (result.message && result.message.senderName) || null;
    }

    return result;
}

async function listChatContacts(userId) {
    const user = await loadUser(userId);
    const allowedRoles = ALLOWED_CONTACT_ROLES_BY_ACTOR[user.role];
    if (!allowedRoles) {
        throw new AppError("Bạn không có quyền xem danh sách liên hệ nội bộ.", 403);
    }

    return {
        items: await chatModel.listChatContacts(user.id, allowedRoles)
    };
}

function normalizeMemberIds(memberIds, excludeUserId) {
    const excluded = String(excludeUserId || "").trim().toLowerCase();
    const seen = new Set();
    const normalized = [];
    for (const rawId of Array.isArray(memberIds) ? memberIds : []) {
        if (typeof rawId !== "string") continue;
        const trimmed = rawId.trim().toLowerCase();
        if (!trimmed || trimmed === excluded || seen.has(trimmed)) continue;
        seen.add(trimmed);
        normalized.push(trimmed);
    }
    return normalized;
}

function assertAllowedGroupMembers(actorRole, targets) {
    const allowedRoles = ALLOWED_GROUP_MEMBER_ROLES_BY_ACTOR[actorRole];
    if (!allowedRoles) {
        throw new AppError("Chỉ Admin hoặc Manager được phép quản lý thành viên nhóm chat.", 403);
    }

    for (const target of targets) {
        assertActiveUser(target);
        assertChatRole(target.role);
        assertStaffBranch(target);
        if (!allowedRoles.has(target.role)) {
            throw new AppError(
                actorRole === "Admin"
                    ? "Admin chỉ được thêm Manager hoặc Employee vào nhóm."
                    : "Manager chỉ được thêm Admin hoặc Employee vào nhóm.",
                403
            );
        }
    }
}

async function createGroupConversation(creatorId, { name, memberIds } = {}) {
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!trimmedName || trimmedName.length > 120) {
        throw new AppError("Tên nhóm phải từ 1 đến 120 ký tự.", 400);
    }

    const uniqueMemberIds = normalizeMemberIds(memberIds, creatorId);
    if (uniqueMemberIds.length === 0) {
        throw new AppError("Vui lòng chọn ít nhất 1 thành viên hợp lệ khác ngoài bạn.", 400);
    }

    return withTransaction(async (transaction) => {
        const creator = await loadUser(creatorId, transaction, "update");
        if (!GROUP_ALLOWED_CREATOR_ROLES.has(creator.role)) {
            throw new AppError("Chỉ Admin hoặc Manager được phép tạo nhóm chat.", 403);
        }

        const targets = [];
        for (const targetId of uniqueMemberIds) {
            const target = await chatModel.getUserContext(targetId, transaction, "shared");
            if (!target) {
                throw new AppError("Không tìm thấy người dùng được chọn vào nhóm.", 404);
            }
            targets.push(target);
        }
        assertAllowedGroupMembers(creator.role, targets);

        const conversation = await chatModel.createConversation({
            conversationType: "GROUP",
            name: trimmedName,
            createdBy: creator.id
        }, transaction);

        await chatModel.addMember(conversation.id, creator.id, transaction);
        for (const target of targets) {
            await chatModel.addMember(conversation.id, target.id, transaction);
        }

        const members = await chatModel.listConversationMembers(conversation.id, transaction);
        return {
            conversation: {
                ...conversation,
                memberCount: members.length
            },
            members,
            created: true
        };
    });
}

async function getConversationMembers(userId, conversationId) {
    return withTransaction(async (transaction) => {
        const user = await loadUser(userId, transaction, "shared");
        const conversation = await chatModel.findAccessibleConversation(
            user,
            conversationId,
            transaction,
            "shared"
        );
        if (!conversation) {
            throw new AppError("Không tìm thấy hội thoại.", 404);
        }

        const members = await chatModel.listConversationMembers(conversationId, transaction);
        return { conversationId, members };
    });
}

async function addGroupMembers(actorId, conversationId, memberIds) {
    const uniqueMemberIds = normalizeMemberIds(memberIds, actorId);
    if (uniqueMemberIds.length === 0) {
        throw new AppError("Vui lòng chọn ít nhất 1 thành viên hợp lệ để thêm vào nhóm.", 400);
    }

    return withTransaction(async (transaction) => {
        const actor = await loadUser(actorId, transaction, "update");
        if (!GROUP_ALLOWED_CREATOR_ROLES.has(actor.role)) {
            throw new AppError("Chỉ Admin hoặc Manager được phép thêm thành viên vào nhóm.", 403);
        }

        const conversation = await chatModel.findAccessibleConversation(
            actor,
            conversationId,
            transaction,
            "update"
        );
        if (!conversation) {
            throw new AppError("Không tìm thấy hội thoại.", 404);
        }
        if (conversation.conversationType !== "GROUP") {
            throw new AppError("Chỉ có thể thêm thành viên vào hội thoại nhóm.", 400);
        }

        const targets = [];
        for (const targetId of uniqueMemberIds) {
            const target = await chatModel.getUserContext(targetId, transaction, "shared");
            if (!target) {
                throw new AppError("Không tìm thấy người dùng được chọn.", 404);
            }
            targets.push(target);
        }
        assertAllowedGroupMembers(actor.role, targets);

        const addedMembers = [];
        for (const target of targets) {
            const added = await chatModel.addMemberIfNotExists(conversationId, target.id, transaction);
            if (added) {
                addedMembers.push({
                    id: target.id,
                    fullName: target.fullName,
                    role: target.role,
                    branchId: target.branchId
                });
            }
        }
        if (addedMembers.length > 0) {
            await chatModel.touchConversation(conversationId, transaction);
        }

        const members = await chatModel.listConversationMembers(conversationId, transaction);
        return {
            conversationId,
            addedMembers,
            members
        };
    });
}

module.exports = {
    openBranchConversation,
    openDirectConversation,
    listConversations,
    listBranchManagers,
    listChatAdmins,
    listChatContacts,
    createGroupConversation,
    getConversationMembers,
    addGroupMembers,
    authorizeConversationAccess,
    projectMessageForRole,
    listMessages,
    markRead,
    sendMessage,
    getNotificationRecipientsForMessage
};
