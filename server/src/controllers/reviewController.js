const reviewService = require("../services/reviewService");
const auditLogService = require("../services/auditLogService");
const commentModel = require("../models/commentModel");

async function createReview(req, res) {
    const { bookId } = req.params;
    const { rate, value, parentId } = req.body;
    const review = await reviewService.createReview({
        bookId,
        userId: req.user.id,
        rate,
        value,
        parentId
    });
    res.status(201).json(review);
}

async function getBookReviews(req, res) {
    const { bookId } = req.params;
    const { page, limit, type, rate } = req.query;
    const result = await reviewService.getBookReviews(bookId, {
        page,
        limit,
        type,
        rate,
        userId: req.user?.id || null
    });
    res.json(result);
}

async function updateReview(req, res) {
    const { id } = req.params;
    const { rate, value } = req.body;
    const updated = await reviewService.updateReview(id, req.user.id, { rate, value });
    res.json(updated);
}

async function deleteReview(req, res) {
    const { id } = req.params;
    const result = await reviewService.deleteReview(id, req.user.id);
    res.json(result);
}

async function adminGetReviews(req, res) {
    const result = await reviewService.adminGetReviews(req.query);
    res.json(result);
}

async function adminChangeStatus(req, res) {
    const { id } = req.params;
    const { isDelete } = req.body;
    const beforeReview = await commentModel.findById(id, { includeDeleted: true });
    const updated = await reviewService.adminChangeReviewStatus(id, isDelete);
    await auditLogService.recordBestEffort(req, { action: isDelete ? "ARCHIVE_REVIEW" : "RESTORE_REVIEW", entityType: "REVIEW", entityId: id, beforeData: beforeReview, afterData: updated });
    res.json(updated);
}


async function getMyReviewedBookIds(req, res) {
    const bookIds = await reviewService.getMyReviewedBookIds(req.user.id);
    res.json(bookIds);
}

module.exports = {
    getMyReviewedBookIds,
    createReview,
    getBookReviews,
    updateReview,
    deleteReview,
    adminGetReviews,
    adminChangeStatus
};
