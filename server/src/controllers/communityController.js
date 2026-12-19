const communityService = require("../services/communityService");

function viewerUserId(req) {
    return req.user ? req.user.id : null;
}

async function listPosts(req, res, next) {
    try {
        const result = await communityService.listPosts({
            page: req.query.page,
            limit: req.query.limit,
            topic: req.query.topic,
            search: req.query.search,
            sort: req.query.sort,
            scope: req.query.scope,
            authorId: req.query.authorId,
            viewerUserId: viewerUserId(req),
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function getHighlights(req, res, next) {
    try {
        const result = await communityService.getHighlights(viewerUserId(req));
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function getMemberProfile(req, res, next) {
    try {
        const result = await communityService.getMemberProfile(req.params.userId);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function createPost(req, res, next) {
    try {
        const result = await communityService.createPost(req.user.id, {
            topic: req.body.topic,
            content: req.body.content,
            bookId: req.body.bookId,
            imageBuffer: req.file ? req.file.buffer || null : null,
        });
        return res.status(201).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function updatePost(req, res, next) {
    try {
        const result = await communityService.updatePost(req.user.id, req.params.id, {
            topic: req.body.topic,
            content: req.body.content,
            bookId: req.body.bookId,
            removeImage: Boolean(req.body.removeImage),
            imageBuffer: req.file ? req.file.buffer || null : null,
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function deletePost(req, res, next) {
    try {
        const result = await communityService.deletePost(req.user.id, req.user.role, req.params.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function toggleLike(req, res, next) {
    try {
        const result = await communityService.toggleLike(req.user.id, req.params.id);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function listComments(req, res, next) {
    try {
        const result = await communityService.listComments(req.params.id, {
            page: req.query.page,
            limit: req.query.limit,
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function createComment(req, res, next) {
    try {
        const result = await communityService.createComment(req.user.id, req.params.id, {
            content: req.body.content,
        });
        return res.status(201).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function deleteComment(req, res, next) {
    try {
        const result = await communityService.deleteComment(req.user.id, req.user.role, req.params.commentId);
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    listPosts,
    getHighlights,
    getMemberProfile,
    createPost,
    updatePost,
    deletePost,
    toggleLike,
    listComments,
    createComment,
    deleteComment,
};
