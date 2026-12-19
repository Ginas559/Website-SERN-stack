const notificationService = require("../services/notificationService");

async function getMyNotifications(req, res, next) {
    try {
        const result = await notificationService.getMyNotifications(req.user.id, {
            page: req.query.page,
            limit: req.query.limit
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function getUnreadCount(req, res, next) {
    try {
        const result = await notificationService.getUnreadCount(req.user.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function markAsRead(req, res, next) {
    try {
        const result = await notificationService.markAsRead(req.user.id, req.params.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function markAllAsRead(req, res, next) {
    try {
        const result = await notificationService.markAllAsRead(req.user.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    getMyNotifications,
    getUnreadCount,
    markAsRead,
    markAllAsRead
};
