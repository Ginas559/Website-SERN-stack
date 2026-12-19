const { emitToUser } = require("./shared/socketServer");
const { NOTIFICATION_EVENTS } = require("./notificationEventContract");

function safeEmit(userId, event, payload) {
    try {
        return emitToUser(userId, event, payload);
    } catch (error) {
        console.error(`Failed to publish ${event} notification event:`, error);
        return false;
    }
}

function publishNotificationCreated(userId, notification, unreadCount) {
    return safeEmit(userId, NOTIFICATION_EVENTS.NEW, { notification, unreadCount });
}

function publishNotificationRead(userId, { notificationId, readAt, unreadCount }) {
    return safeEmit(userId, NOTIFICATION_EVENTS.READ, {
        notificationId,
        readAt,
        unreadCount
    });
}

function publishNotificationsReadAll(userId, { readAt }) {
    return safeEmit(userId, NOTIFICATION_EVENTS.READ_ALL, {
        readAt,
        unreadCount: 0
    });
}

module.exports = {
    publishNotificationCreated,
    publishNotificationRead,
    publishNotificationsReadAll
};
