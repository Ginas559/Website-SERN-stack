const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/chatController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { CHAT_ROLES } = require("../services/chatPolicy");
const { validateChatMessageContent, normalizeChatMessageContent } = require("../utils/chatMessageContent");

const router = express.Router();

router.use(protect, restrictTo(...CHAT_ROLES));

router.post(
    "/branches/:branchId/conversations",
    restrictTo("Customer"),
    [
        param("branchId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã chi nhánh không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.openBranchConversation
);

router.post(
    "/direct-conversations",
    restrictTo("Employee", "Manager", "Admin"),
    [
        body("targetUserId")
            .isUUID()
            .withMessage("Mã người nhận không hợp lệ.")
            .bail()
    ],
    validate,
    controller.openDirectConversation
);

router.get(
    "/conversations",
    [
        query("page")
            .optional()
            .isInt({ min: 1, max: 1000000 })
            .withMessage("Số trang không hợp lệ.")
            .bail()
            .toInt(),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số lượng mỗi trang không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.listConversations
);

router.get(
    "/managers",
    restrictTo("Employee"),
    controller.listBranchManagers
);

router.get(
    "/admins",
    restrictTo("Manager"),
    controller.listChatAdmins
);

router.get(
    "/conversations/:conversationId/messages",
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt(),
        query("beforeId")
            .optional()
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Cursor tin nhắn không hợp lệ.")
            .bail()
            .toInt(),
        query("limit")
            .optional()
            .isInt({ min: 1, max: 100 })
            .withMessage("Số lượng mỗi trang không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.listMessages
);

router.patch(
    "/conversations/:conversationId/read",
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.markRead
);

router.post(
    "/conversations/:conversationId/messages",
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt(),
        body("content")
            .custom((content) => validateChatMessageContent(content).error !== "invalid_type")
            .withMessage("Nội dung tin nhắn không hợp lệ.")
            .bail()
            .custom((content) => validateChatMessageContent(content).error !== "empty")
            .withMessage("Nội dung tin nhắn không được để trống.")
            .bail()
            .custom((content) => validateChatMessageContent(content).error !== "too_long")
            .withMessage("Tin nhắn không được vượt quá 2000 ký tự sau khi trim.")
            .bail()
            .customSanitizer(normalizeChatMessageContent),
        body("clientMessageId")
            .isUUID()
            .withMessage("clientMessageId phải là UUID hợp lệ.")
            .bail()
    ],
    validate,
    controller.sendMessage
);

module.exports = router;
