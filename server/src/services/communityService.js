const AppError = require("../utils/AppError");
const communityModel = require("../models/communityModel");
const cloudinaryService = require("./cloudinaryService");
const {
    COMMUNITY_TOPICS,
    COMMUNITY_TOPIC_CODES,
    MAX_POST_CONTENT_LENGTH,
    MAX_COMMENT_CONTENT_LENGTH,
    COMMUNITY_IMAGE_FOLDER
} = require("../constants/communityConstants");

const MAX_INT32 = 2147483647;
const POST_SORTS = new Set(["newest", "trending"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateMemberId(value) {
    if (typeof value !== "string" || !UUID_PATTERN.test(value.trim())) {
        throw new AppError("Mã thành viên không hợp lệ.", 400);
    }
    return value.trim();
}

function parsePositiveInt(value, label, { min = 1, max = MAX_INT32 } = {}) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        throw new AppError(`${label} không hợp lệ.`, 400);
    }
    return parsed;
}

function validateTopic(topic) {
    if (typeof topic !== "string" || !COMMUNITY_TOPIC_CODES.includes(topic)) {
        throw new AppError("Chủ đề bài viết không hợp lệ.", 400);
    }
    return topic;
}

function validatePostContent(content) {
    if (typeof content !== "string") {
        throw new AppError("Nội dung bài viết là bắt buộc.", 400);
    }
    const normalized = content.trim();
    if (!normalized || normalized.length > MAX_POST_CONTENT_LENGTH) {
        throw new AppError(`Nội dung bài viết phải từ 1 đến ${MAX_POST_CONTENT_LENGTH} ký tự.`, 400);
    }
    return normalized;
}

function validateCommentContent(content) {
    if (typeof content !== "string") {
        throw new AppError("Nội dung bình luận là bắt buộc.", 400);
    }
    const normalized = content.trim();
    if (!normalized || normalized.length > MAX_COMMENT_CONTENT_LENGTH) {
        throw new AppError(`Nội dung bình luận phải từ 1 đến ${MAX_COMMENT_CONTENT_LENGTH} ký tự.`, 400);
    }
    return normalized;
}

async function validateOptionalBookId(bookId) {
    if (bookId === null || bookId === undefined || bookId === "") {
        return null;
    }
    const parsedId = parsePositiveInt(bookId, "Mã sách đính kèm");
    const book = await communityModel.findActiveBookById(parsedId);
    if (!book) {
        throw new AppError("Sách đính kèm không tồn tại hoặc đã ngừng bán.", 404);
    }
    return parsedId;
}

async function listPosts({
    page = 1,
    limit = 10,
    topic = "ALL",
    search = "",
    sort = "newest",
    scope = "all",
    authorId = null,
    viewerUserId = null,
} = {}) {
    if (scope === "mine" && !viewerUserId) {
        throw new AppError("Vui lòng đăng nhập để xem bài viết của bạn.", 401);
    }
    if (sort !== "newest" && !POST_SORTS.has(sort)) {
        throw new AppError("Kiểu sắp xếp bài viết không hợp lệ.", 400);
    }

    const safePage = parsePositiveInt(page, "Trang", { min: 1, max: 1000 });
    const safeLimit = parsePositiveInt(limit, "Số bài mỗi trang", { min: 1, max: 50 });
    const validTopic = (typeof topic === "string" && topic !== "ALL" && topic !== "")
        ? validateTopic(topic)
        : null;
    const resolvedAuthorId = scope === "mine"
        ? viewerUserId
        : (authorId ? validateMemberId(authorId) : null);

    const result = await communityModel.findPosts({
        page: safePage,
        limit: safeLimit,
        topic: validTopic,
        search: typeof search === "string" ? search : "",
        sort,
        authorId: resolvedAuthorId,
        viewerUserId,
    });

    return {
        posts: result.posts,
        total: result.total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(result.total / safeLimit),
    };
}

async function getHighlights(viewerUserId = null) {
    const { topicCounts, topMembers, featuredPost } = await communityModel.getHighlights(viewerUserId);
    const topics = COMMUNITY_TOPIC_CODES.map((code) => ({
        code,
        label: COMMUNITY_TOPICS[code].label,
        count: topicCounts[code] || 0,
    }));
    return { topics, topMembers, featuredPost };
}

async function getMemberProfile(userId) {
    const validId = validateMemberId(userId);
    const profile = await communityModel.findMemberProfile(validId);
    if (!profile) {
        throw new AppError("Không tìm thấy thành viên.", 404);
    }
    return profile;
}

async function createPost(userId, { topic, content, bookId = null, imageBuffer = null } = {}) {
    const validTopic = validateTopic(topic);
    const normalizedContent = validatePostContent(content);
    const validBookId = await validateOptionalBookId(bookId);

    return cloudinaryService.persistUploadedImage(
        imageBuffer,
        COMMUNITY_IMAGE_FOLDER,
        async (imageUrl) => communityModel.createPost({
            userId,
            topic: validTopic,
            content: normalizedContent,
            imageUrl,
            bookId: validBookId,
        })
    );
}

async function updatePost(userId, postId, { topic, content, bookId, removeImage = false, imageBuffer = null } = {}) {
    const parsedId = parsePositiveInt(postId, "Mã bài viết");
    const existing = await communityModel.findPostById(parsedId, userId);
    if (!existing) {
        throw new AppError("Không tìm thấy bài viết.", 404);
    }
    if (String(existing.userId).toLowerCase() !== String(userId).toLowerCase()) {
        throw new AppError("Bạn chỉ có thể chỉnh sửa bài viết của chính mình.", 403);
    }

    const changes = {};
    if (topic !== undefined) changes.topic = validateTopic(topic);
    if (content !== undefined) changes.content = validatePostContent(content);
    if (bookId !== undefined) changes.bookId = await validateOptionalBookId(bookId);

    if (imageBuffer) {
        return cloudinaryService.persistUploadedImage(
            imageBuffer,
            COMMUNITY_IMAGE_FOLDER,
            async (newImageUrl) => communityModel.updatePost(parsedId, { ...changes, imageUrl: newImageUrl }, userId)
        );
    }

    changes.imageUrl = removeImage ? null : existing.imageUrl;
    return communityModel.updatePost(parsedId, changes, userId);
}

async function deletePost(userId, userRole, postId) {
    const parsedId = parsePositiveInt(postId, "Mã bài viết");
    const existing = await communityModel.findPostById(parsedId);
    if (!existing) {
        throw new AppError("Không tìm thấy bài viết.", 404);
    }

    const isOwner = userId != null
        && String(existing.userId).toLowerCase() === String(userId).toLowerCase();
    if (!isOwner && userRole !== "Admin") {
        throw new AppError("Bạn chỉ có thể xóa bài viết của chính mình.", 403);
    }

    await communityModel.softDeletePost(parsedId);
    return { deleted: true, postId: parsedId };
}

async function toggleLike(userId, postId) {
    const parsedId = parsePositiveInt(postId, "Mã bài viết");
    const result = await communityModel.toggleLike(parsedId, userId);
    if (!result) {
        throw new AppError("Không tìm thấy bài viết.", 404);
    }
    return { postId: parsedId, liked: result.liked, likeCount: result.likeCount };
}

async function listComments(postId, { page = 1, limit = 20 } = {}) {
    const parsedId = parsePositiveInt(postId, "Mã bài viết");
    const post = await communityModel.findPostById(parsedId);
    if (!post) {
        throw new AppError("Không tìm thấy bài viết.", 404);
    }

    const safePage = parsePositiveInt(page, "Trang", { min: 1, max: 1000 });
    const safeLimit = parsePositiveInt(limit, "Số bình luận mỗi trang", { min: 1, max: 50 });

    const result = await communityModel.findCommentsByPostId(parsedId, { page: safePage, limit: safeLimit });
    return {
        comments: result.comments,
        total: result.total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(result.total / safeLimit),
    };
}

async function createComment(userId, postId, { content } = {}) {
    const parsedId = parsePositiveInt(postId, "Mã bài viết");
    const normalizedContent = validateCommentContent(content);
    const post = await communityModel.findPostById(parsedId);
    if (!post) {
        throw new AppError("Không tìm thấy bài viết.", 404);
    }

    return communityModel.createComment({ postId: parsedId, userId, content: normalizedContent });
}

async function deleteComment(userId, userRole, commentId) {
    const parsedId = parsePositiveInt(commentId, "Mã bình luận");
    const existing = await communityModel.findCommentById(parsedId);
    if (!existing) {
        throw new AppError("Không tìm thấy bình luận.", 404);
    }

    const isOwner = userId != null
        && String(existing.userId).toLowerCase() === String(userId).toLowerCase();
    if (!isOwner && userRole !== "Admin") {
        throw new AppError("Bạn chỉ có thể xóa bình luận của chính mình.", 403);
    }

    await communityModel.softDeleteComment(parsedId);
    return { deleted: true, commentId: parsedId };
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
