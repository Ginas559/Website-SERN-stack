const AppError = require("../utils/AppError");
const notificationModel = require("../models/notificationModel");
const notificationEventPublisher = require("../realtime/notificationEventPublisher");
const {
    NOTIFICATION_TYPES,
    NOTIFICATION_CATEGORIES
} = require("../constants/notificationConstants");

const MAX_TITLE_LENGTH = 200;
const MAX_BODY_LENGTH = 500;
const MAX_NOTIFICATION_ID = 2147483647;
const CHAT_PREVIEW_LENGTH = 120;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORDER_STATUS_NAMES = Object.freeze({
    0: "Pending",
    1: "Confirmed",
    2: "Shipping",
    3: "Completed",
    4: "Cancelled"
});

const ORDER_STATUS_LABELS = Object.freeze({
    Pending: "Chờ xử lý",
    Confirmed: "Đã xác nhận",
    Shipping: "Đang giao hàng",
    Delivered: "Đã giao hàng",
    Completed: "Hoàn thành",
    Cancelled: "Đã hủy"
});


const VALID_TYPES = new Set(Object.values(NOTIFICATION_TYPES));
const VALID_CATEGORIES = new Set(Object.values(NOTIFICATION_CATEGORIES));

function isValidType(type) {
    return VALID_TYPES.has(type);
}

function isValidCategory(category) {
    return VALID_CATEGORIES.has(category);
}

async function notifySafe({
    userId,
    type,
    category,
    title,
    body,
    metadata = null,
    dedupeKey = null
} = {}) {
    try {
        const normalizedTitle = typeof title === "string" ? title.trim() : "";
        const normalizedBody = typeof body === "string" ? body.trim() : "";
        if (!userId
            || !normalizedTitle
            || !normalizedBody
            || !isValidType(type)
            || !isValidCategory(category)) {
            return { created: false, notification: null };
        }

        const result = await notificationModel.createNotification({
            userId,
            type,
            category,
            title: normalizedTitle.slice(0, MAX_TITLE_LENGTH),
            body: normalizedBody.slice(0, MAX_BODY_LENGTH),
            metadata,
            dedupeKey
        });

        if (result.created) {
            try {
                const unreadCount = await notificationModel.countUnreadByUserId(userId);
                notificationEventPublisher.publishNotificationCreated(
                    userId,
                    result.notification,
                    unreadCount
                );
            } catch (publishError) {
                console.error("Failed to create/publish notification:", publishError);
            }
        }

        return { created: result.created, notification: result.notification };
    } catch (error) {
        console.error("Failed to create/publish notification:", error);
        return { created: false, notification: null };
    }
}

async function notifyManySafe(items = []) {
    if (!Array.isArray(items)) return [];
    const results = [];
    for (const item of items) {
        try {
            results.push(await notifySafe(item));
        } catch (error) {
            console.error("Failed to create/publish notification:", error);
            results.push({ created: false, notification: null });
        }
    }
    return results;
}

function parsePositiveInt(value, fallback) {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value === "string" && !/^\d+$/.test(value.trim())) return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) return null;
    return parsed;
}

function parsePagination({ page, limit } = {}) {
    const parsedPage = parsePositiveInt(page, 1);
    if (parsedPage === null || parsedPage > 1000) {
        throw new AppError("Số trang không hợp lệ.", 400);
    }

    const parsedLimit = parsePositiveInt(limit, 10);
    if (parsedLimit === null || parsedLimit > 50) {
        throw new AppError("Số lượng mỗi trang không hợp lệ.", 400);
    }

    return { page: parsedPage, limit: parsedLimit };
}

function parseNotificationId(notificationId) {
    let parsed;
    if (typeof notificationId === "number") {
        parsed = notificationId;
    } else if (typeof notificationId === "string" && /^\d+$/.test(notificationId.trim())) {
        parsed = Number(notificationId.trim());
    } else {
        parsed = NaN;
    }

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_NOTIFICATION_ID) {
        throw new AppError("ID thông báo không hợp lệ.", 400);
    }
    return parsed;
}

async function getMyNotifications(userId, { page = 1, limit = 10 } = {}) {
    const pagination = parsePagination({ page, limit });
    const { notifications, total } = await notificationModel.findByUserId(userId, pagination);
    const unreadCount = await notificationModel.countUnreadByUserId(userId);

    return {
        notifications,
        unreadCount,
        total,
        page: pagination.page,
        limit: pagination.limit,
        totalPages: Math.ceil(total / pagination.limit)
    };
}

async function getUnreadCount(userId) {
    const unreadCount = await notificationModel.countUnreadByUserId(userId);
    return { unreadCount };
}

async function markAsRead(userId, notificationId) {
    const parsedId = parseNotificationId(notificationId);
    const notification = await notificationModel.markAsRead(parsedId, userId);
    if (!notification) {
        throw new AppError("Không tìm thấy thông báo.", 404);
    }

    const unreadCount = await notificationModel.countUnreadByUserId(userId);
    try {
        notificationEventPublisher.publishNotificationRead(userId, {
            notificationId: notification.id,
            readAt: notification.readAt,
            unreadCount
        });
    } catch (publishError) {
        console.error("Failed to create/publish notification:", publishError);
    }

    return { notification, unreadCount };
}

async function markAllAsRead(userId) {
    const { updatedCount, readAt } = await notificationModel.markAllAsRead(userId);
    if (updatedCount > 0) {
        try {
            notificationEventPublisher.publishNotificationsReadAll(userId, { readAt });
        } catch (publishError) {
            console.error("Failed to create/publish notification:", publishError);
        }
    }
    return { updatedCount, unreadCount: 0, readAt };
}

function normalizeOrderStatus(status) {
    if (typeof status === "number" && Object.prototype.hasOwnProperty.call(ORDER_STATUS_NAMES, status)) {
        return ORDER_STATUS_NAMES[status];
    }
    const trimmed = typeof status === "string" ? status.trim() : "";
    if (Object.prototype.hasOwnProperty.call(ORDER_STATUS_NAMES, trimmed)) {
        return ORDER_STATUS_NAMES[trimmed];
    }
    return trimmed;
}

function orderStatusLabel(status) {
    const name = normalizeOrderStatus(status);
    return ORDER_STATUS_LABELS[name] || name;
}

function previewChatContent(content) {
    const text = typeof content === "string" ? content.trim() : "";
    if (text.length <= CHAT_PREVIEW_LENGTH) return text;
    return `${text.slice(0, CHAT_PREVIEW_LENGTH)}...`;
}

async function notifyOrderStatusChangeSafe({ userId, orderId, status } = {}) {
    try {
        if (userId === undefined || userId === null
            || orderId === undefined || orderId === null || orderId === ""
            || status === undefined || status === null || status === "") {
            return { created: false, notification: null };
        }
        if (!UUID_PATTERN.test(String(userId).trim())) {
            return { created: false, notification: null };
        }
        const normalizedStatus = normalizeOrderStatus(status);
        if (!normalizedStatus) {
            return { created: false, notification: null };
        }
        const label = orderStatusLabel(normalizedStatus);
        return await notifySafe({
            userId,
            type: NOTIFICATION_TYPES.ORDER_STATUS_UPDATED,
            category: NOTIFICATION_CATEGORIES.ORDER,
            title: `Đơn hàng #${orderId} ${label}`,
            body: `Đơn hàng #${orderId} của bạn đã chuyển sang trạng thái ${label}.`,
            metadata: {
                orderId,
                status: normalizedStatus,
                route: { tab: "orders" }
            },
            dedupeKey: `order-status:${orderId}:${normalizedStatus}`
        });
    } catch (error) {
        console.error("Failed to create/publish notification:", error);
        return { created: false, notification: null };
    }
}

async function notifyChatMessageSafe({ recipientIds = [], message, senderName } = {}) {
    try {
        if (!message) {
            return { created: false, notification: null };
        }
        const senderId = message.senderId;
        const candidateRecipients = (Array.isArray(recipientIds) ? recipientIds : [])
            .filter((id) => typeof id === "string" && id.trim().length > 0)
            .filter((id) => String(id).toLowerCase() !== String(senderId || "").toLowerCase());
        const recipients = [...new Set(candidateRecipients)];
        if (recipients.length === 0) {
            return { created: false, notification: null };
        }

        const preview = previewChatContent(message.content);
        const hasImage = typeof message.imageUrl === "string" && message.imageUrl.trim().length > 0;
        const body = preview || (hasImage ? "Đã gửi một hình ảnh" : "");
        if (!body) {
            return { created: false, notification: null };
        }
        const cleanSenderName = typeof senderName === "string" ? senderName.trim() : "";
        const items = recipients.map((userId) => ({
            userId,
            type: NOTIFICATION_TYPES.CHAT_MESSAGE,
            category: NOTIFICATION_CATEGORIES.CHAT,
            title: cleanSenderName ? `Tin nhắn mới từ ${cleanSenderName}` : "Bạn có tin nhắn mới",
            body,
            metadata: {
                conversationId: message.conversationId,
                messageId: message.id,
                route: { tab: "chat" }
            },
            dedupeKey: `chat-msg:${message.id}`
        }));

        const results = await notifyManySafe(items);
        const createdNotification = results.find((result) => result.created)?.notification || null;
        return { created: results.some((result) => result.created), notification: createdNotification, results };
    } catch (error) {
        console.error("Failed to create/publish notification:", error);
        return { created: false, notification: null };
    }
}

module.exports = {
    notifySafe,
    notifyManySafe,
    notifyOrderStatusChangeSafe,
    notifyChatMessageSafe,
    getMyNotifications,
    getUnreadCount,
    markAsRead,
    markAllAsRead
};
