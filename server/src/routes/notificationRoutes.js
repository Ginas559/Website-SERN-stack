const express = require("express");
const controller = require("../controllers/notificationController");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { REALTIME_ROLES } = require("../realtime/shared/realtimePolicy");

const router = express.Router();

router.use(protect, restrictTo(...REALTIME_ROLES));

router.get("/", controller.getMyNotifications);
router.get("/unread-count", controller.getUnreadCount);
router.patch("/read-all", controller.markAllAsRead);
router.patch("/:id/read", controller.markAsRead);

module.exports = router;
