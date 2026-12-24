const chatApplicationService = require("../services/chatApplicationService");
const chatService = require("../services/chatService");

async function openBranchConversation(req, res, next) {
    try {
        const result = await chatService.openBranchConversation(req.user.id, req.params.branchId);
        return res.status(result.created ? 201 : 200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        return next(error);
    }
}

async function openDirectConversation(req, res, next) {
    try {
        const result = await chatService.openDirectConversation(req.user.id, req.body.targetUserId);
        return res.status(result.created ? 201 : 200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        return next(error);
    }
}

async function listConversations(req, res, next) {
    try {
        const result = await chatService.listConversations(req.user.id, {
            page: req.query.page ? Number(req.query.page) : 1,
            limit: req.query.limit ? Number(req.query.limit) : 30
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function listBranchManagers(req, res, next) {
    try {
        const result = await chatService.listBranchManagers(req.user.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function listChatAdmins(req, res, next) {
    try {
        const result = await chatService.listChatAdmins(req.user.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function listMessages(req, res, next) {
    try {
        const result = await chatService.listMessages(
            req.user.id,
            req.params.conversationId,
            {
                beforeId: req.query.beforeId ? Number(req.query.beforeId) : null,
                limit: req.query.limit ? Number(req.query.limit) : 30
            }
        );
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function markRead(req, res, next) {
    try {
        const result = await chatApplicationService.markRead(req.user.id, req.params.conversationId);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function sendMessage(req, res, next) {
    try {
        const message = {
            content: req.body.content,
            clientMessageId: req.body.clientMessageId
        };
        if (req.file) {
            message.imageBuffer = req.file.buffer || null;
        }
        const result = await chatApplicationService.sendMessage(
            req.user.id,
            req.params.conversationId,
            message
        );
        return res.status(result.created ? 201 : 200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        return next(error);
    }
}

async function listChatContacts(req, res, next) {
    try {
        const result = await chatService.listChatContacts(req.user.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function createGroupConversation(req, res, next) {
    try {
        const result = await chatService.createGroupConversation(req.user.id, {
            name: req.body.name,
            memberIds: req.body.memberIds
        });
        return res.status(201).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function getGroupMembers(req, res, next) {
    try {
        const result = await chatService.getConversationMembers(
            req.user.id,
            req.params.conversationId
        );
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function addGroupMembers(req, res, next) {
    try {
        const result = await chatService.addGroupMembers(
            req.user.id,
            req.params.conversationId,
            req.body.memberIds
        );
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    openBranchConversation,
    openDirectConversation,
    listConversations,
    listBranchManagers,
    listChatAdmins,
    listChatContacts,
    createGroupConversation,
    getGroupMembers,
    addGroupMembers,
    listMessages,
    markRead,
    sendMessage
};
