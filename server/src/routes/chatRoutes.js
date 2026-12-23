const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/chatController");
const validate = require("../middleware/validateMiddleware");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { CHAT_ROLES } = require("../services/chatPolicy");
const { imageUploadMiddleware } = require("../middleware/imageUploadMiddleware");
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
    "/contacts",
    restrictTo("Employee", "Manager", "Admin"),
    controller.listChatContacts
);

router.post(
    "/groups",
    restrictTo("Admin", "Manager"),
    [
        body("name")
            .isString()
            .withMessage("Tên nhóm không hợp lệ.")
            .bail()
            .trim()
            .isLength({ min: 1, max: 120 })
            .withMessage("Tên nhóm phải từ 1 đến 120 ký tự."),
        body("memberIds")
            .isArray({ min: 1, max: 50 })
            .withMessage("Vui lòng chọn từ 1 đến 50 thành viên."),
        body("memberIds.*")
            .isUUID()
            .withMessage("Mã thành viên không hợp lệ.")
    ],
    validate,
    controller.createGroupConversation
);

router.get(
    "/conversations/:conversationId/members",
    restrictTo("Employee", "Manager", "Admin"),
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt()
    ],
    validate,
    controller.getGroupMembers
);

router.post(
    "/conversations/:conversationId/members",
    restrictTo("Admin", "Manager"),
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt(),
        body("memberIds")
            .isArray({ min: 1, max: 50 })
            .withMessage("Vui lòng chọn từ 1 đến 50 thành viên."),
        body("memberIds.*")
            .isUUID()
            .withMessage("Mã thành viên không hợp lệ.")
    ],
    validate,
    controller.addGroupMembers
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
    imageUploadMiddleware,
    [
        param("conversationId")
            .isInt({ min: 1, max: 2147483647 })
            .withMessage("Mã hội thoại không hợp lệ.")
            .bail()
            .toInt(),
        body("content")
            .custom((content, { req }) => (
                validateChatMessageContent(content, { allowEmpty: Boolean(req.file) }).error !== "invalid_type"
            ))
            .withMessage("Nội dung tin nhắn không hợp lệ.")
            .bail()
            .custom((content, { req }) => (
                validateChatMessageContent(content, { allowEmpty: Boolean(req.file) }).error !== "empty"
            ))
            .withMessage("Nội dung tin nhắn không được để trống.")
            .bail()
            .custom((content, { req }) => (
                validateChatMessageContent(content, { allowEmpty: Boolean(req.file) }).error !== "too_long"
            ))
            .withMessage("Tin nhắn không được vượt quá 2000 ký tự.")
            .bail()
            .customSanitizer((content, { req }) => (
                normalizeChatMessageContent(content, { allowEmpty: Boolean(req.file) })
            )),
        body("clientMessageId")
            .isUUID()
            .withMessage("clientMessageId phải là UUID hợp lệ.")
            .bail()
    ],
    validate,
    controller.sendMessage
);

module.exports = router;
