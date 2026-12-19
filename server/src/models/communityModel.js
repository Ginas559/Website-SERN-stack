const { sql, connectDB } = require("../config/connectDB");

const BOOK_FIELDS = `
    b.id AS book_ref_id,
    b.title AS book_title,
    b.author AS book_author,
    b.price AS book_price,
    b.discount AS book_discount,
    b.image AS book_image,
    b.isDelete AS book_is_delete
`;

const POST_SELECT = `
    SELECT
        p.id,
        p.user_id,
        p.topic,
        p.content,
        p.image_url,
        p.book_id,
        p.created_at,
        p.updated_at,
        u.id AS author_id,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.avatar AS author_avatar,
        u.role AS author_role,
        ${BOOK_FIELDS},
        like_cnt.cnt AS like_count,
        comment_cnt.cnt AS comment_count,
        CASE WHEN liked.user_id IS NULL THEN 0 ELSE 1 END AS is_liked
    FROM dbo.CommunityPosts p
    INNER JOIN dbo.Users u ON u.id = p.user_id
    LEFT JOIN dbo.books b ON b.id = p.book_id
    OUTER APPLY (SELECT COUNT(*) AS cnt FROM dbo.CommunityPostLikes pl WHERE pl.post_id = p.id) like_cnt
    OUTER APPLY (SELECT COUNT(*) AS cnt FROM dbo.CommunityPostComments pc WHERE pc.post_id = p.id AND pc.is_deleted = 0) comment_cnt
    LEFT JOIN dbo.CommunityPostLikes liked ON liked.post_id = p.id AND liked.user_id = @viewer_id
`;

const COMMENT_SELECT = `
    SELECT
        c.id,
        c.post_id,
        c.user_id,
        c.content,
        c.created_at,
        u.id AS author_id,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.avatar AS author_avatar,
        u.role AS author_role
    FROM dbo.CommunityPostComments c
    INNER JOIN dbo.Users u ON u.id = c.user_id
`;

function mapBook(row) {
    return {
        id: row.book_ref_id,
        title: row.book_title,
        author: row.book_author,
        price: row.book_price,
        discount: row.book_discount,
        image: row.book_image,
    };
}

function mapAuthor(row) {
    return {
        id: row.author_id,
        fullName: row.author_full_name,
        username: row.author_username,
        avatar: row.author_avatar,
        role: row.author_role,
    };
}

function mapPost(row) {
    return {
        id: row.id,
        userId: row.user_id,
        topic: row.topic,
        content: row.content,
        imageUrl: row.image_url,
        bookId: row.book_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        author: mapAuthor(row),
        book: row.book_ref_id != null && row.book_is_delete === 0 ? mapBook(row) : null,
        likeCount: row.like_count,
        commentCount: row.comment_count,
        isLiked: row.is_liked === 1,
    };
}

function mapComment(row) {
    return {
        id: row.id,
        postId: row.post_id,
        userId: row.user_id,
        content: row.content,
        createdAt: row.created_at,
        author: mapAuthor(row),
    };
}

function viewerInput(request, viewerUserId) {
    return request.input("viewer_id", sql.Char(36), viewerUserId || null);
}

async function findActiveBookById(bookId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("book_id", sql.Int, bookId)
        .query(`SELECT id, title, author, price, discount, image
                FROM dbo.books
                WHERE id = @book_id AND isDelete = 0`);
    const row = result.recordset[0];
    if (!row) return null;
    return {
        id: row.id,
        title: row.title,
        author: row.author,
        price: row.price,
        discount: row.discount,
        image: row.image,
    };
}

async function createPost({ userId, topic, content, imageUrl = null, bookId = null }) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("user_id", sql.Char(36), userId)
        .input("topic", sql.VarChar(32), topic)
        .input("content", sql.NVarChar(3000), content)
        .input("image_url", sql.NVarChar(255), imageUrl)
        .input("book_id", sql.Int, bookId)
        .query(`INSERT INTO dbo.CommunityPosts (user_id, topic, content, image_url, book_id)
                OUTPUT INSERTED.id
                VALUES (@user_id, @topic, @content, @image_url, @book_id)`);
    const postId = result.recordset[0].id;
    return findPostById(postId, userId);
}

async function findPostById(postId, viewerUserId = null) {
    const pool = await connectDB();
    const request = viewerInput(pool.request(), viewerUserId)
        .input("post_id", sql.Int, postId);
    const result = await request.query(`${POST_SELECT}
        WHERE p.id = @post_id AND p.is_deleted = 0`);
    const row = result.recordset[0];
    return row ? mapPost(row) : null;
}

async function findPosts({
    page = 1,
    limit = 10,
    topic = null,
    search = "",
    sort = "newest",
    authorId = null,
    viewerUserId = null,
} = {}) {
    const pool = await connectDB();

    const filters = ["p.is_deleted = 0"];
    if (topic) filters.push("p.topic = @topic");
    if (authorId) filters.push("p.user_id = @author_id");
    const keyword = typeof search === "string" ? search.trim() : "";
    if (keyword) filters.push("(p.content LIKE @search OR b.title LIKE @search)");
    const whereClause = filters.join(" AND ");

    const orderClause = sort === "trending"
        ? "ORDER BY (like_cnt.cnt * 2 + comment_cnt.cnt) DESC, p.created_at DESC, p.id DESC"
        : "ORDER BY p.created_at DESC, p.id DESC";

    const offset = (Math.max(1, page) - 1) * limit;

    const buildRequest = () => {
        const request = viewerInput(pool.request(), viewerUserId)
            .input("offset", sql.Int, offset)
            .input("limit", sql.Int, limit);
        if (topic) request.input("topic", sql.VarChar(32), topic);
        if (authorId) request.input("author_id", sql.Char(36), authorId);
        if (keyword) request.input("search", sql.NVarChar(4000), `%${keyword}%`);
        return request;
    };

    const listResult = await buildRequest().query(`${POST_SELECT}
        WHERE ${whereClause}
        ${orderClause}
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);

    const countResult = await buildRequest().query(`SELECT COUNT(*) AS total
        FROM dbo.CommunityPosts p
        LEFT JOIN dbo.books b ON b.id = p.book_id
        WHERE ${whereClause}`);

    return {
        posts: listResult.recordset.map(mapPost),
        total: countResult.recordset[0].total,
    };
}

async function updatePost(postId, { topic, content, imageUrl, bookId } = {}, viewerUserId = null) {
    const pool = await connectDB();
    const request = pool.request().input("post_id", sql.Int, postId);

    const sets = [];
    if (topic !== undefined) {
        sets.push("topic = @topic");
        request.input("topic", sql.VarChar(32), topic);
    }
    if (content !== undefined) {
        sets.push("content = @content");
        request.input("content", sql.NVarChar(3000), content);
    }
    if (imageUrl !== undefined) {
        sets.push("image_url = @image_url");
        request.input("image_url", sql.NVarChar(255), imageUrl);
    }
    if (bookId !== undefined) {
        sets.push("book_id = @book_id");
        request.input("book_id", sql.Int, bookId);
    }
    sets.push("updated_at = SYSUTCDATETIME()");

    const result = await request.query(`UPDATE dbo.CommunityPosts
        SET ${sets.join(", ")}
        WHERE id = @post_id AND is_deleted = 0`);

    if (!result.rowsAffected[0]) return null;
    return findPostById(postId, viewerUserId);
}

async function softDeletePost(postId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("post_id", sql.Int, postId)
        .query(`UPDATE dbo.CommunityPosts
                SET is_deleted = 1, updated_at = SYSUTCDATETIME()
                WHERE id = @post_id AND is_deleted = 0`);
    return result.rowsAffected[0] > 0;
}

async function toggleLike(postId, userId) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const postReq = new sql.Request(transaction)
            .input("post_id", sql.Int, postId);
        const post = await postReq.query(
            "SELECT id FROM dbo.CommunityPosts WHERE id = @post_id AND is_deleted = 0"
        );
        if (!post.recordset[0]) {
            await transaction.rollback();
            return null;
        }

        const likeReq = new sql.Request(transaction)
            .input("post_id", sql.Int, postId)
            .input("user_id", sql.Char(36), userId);
        const deleted = await likeReq.query(
            "DELETE FROM dbo.CommunityPostLikes WHERE post_id = @post_id AND user_id = @user_id"
        );

        let liked;
        if (deleted.rowsAffected[0] > 0) {
            liked = false;
        } else {
            const insertReq = new sql.Request(transaction)
                .input("post_id", sql.Int, postId)
                .input("user_id", sql.Char(36), userId);
            await insertReq.query(
                "INSERT INTO dbo.CommunityPostLikes (post_id, user_id) VALUES (@post_id, @user_id)"
            );
            liked = true;
        }

        const countReq = new sql.Request(transaction)
            .input("post_id", sql.Int, postId);
        const count = await countReq.query(
            "SELECT COUNT(*) AS cnt FROM dbo.CommunityPostLikes WHERE post_id = @post_id"
        );

        await transaction.commit();
        return { liked, likeCount: count.recordset[0].cnt };
    } catch (error) {
        await transaction.rollback();
        if (error && (error.number === 2601 || error.number === 2627)) {
            return toggleLike(postId, userId);
        }
        throw error;
    }
}

async function findCommentsByPostId(postId, { page = 1, limit = 20 } = {}) {
    const pool = await connectDB();
    const offset = (Math.max(1, page) - 1) * limit;

    const listResult = await pool.request()
        .input("post_id", sql.Int, postId)
        .input("offset", sql.Int, offset)
        .input("limit", sql.Int, limit)
        .query(`${COMMENT_SELECT}
            WHERE c.post_id = @post_id AND c.is_deleted = 0
            ORDER BY c.created_at ASC, c.id ASC
            OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);

    const totalResult = await pool.request()
        .input("post_id", sql.Int, postId)
        .query(`SELECT COUNT(*) AS total
                FROM dbo.CommunityPostComments
                WHERE post_id = @post_id AND is_deleted = 0`);

    return {
        comments: listResult.recordset.map(mapComment),
        total: totalResult.recordset[0].total,
    };
}

async function createComment({ postId, userId, content }) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("post_id", sql.Int, postId)
        .input("user_id", sql.Char(36), userId)
        .input("content", sql.NVarChar(1000), content)
        .query(`INSERT INTO dbo.CommunityPostComments (post_id, user_id, content)
                OUTPUT INSERTED.id
                VALUES (@post_id, @user_id, @content)`);
    const commentId = result.recordset[0].id;

    const fetched = await pool.request()
        .input("comment_id", sql.Int, commentId)
        .query(`${COMMENT_SELECT} WHERE c.id = @comment_id AND c.is_deleted = 0`);
    const row = fetched.recordset[0];
    return row ? mapComment(row) : null;
}

async function findCommentById(commentId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("comment_id", sql.Int, commentId)
        .query(`SELECT id, post_id, user_id, content, created_at
                FROM dbo.CommunityPostComments
                WHERE id = @comment_id AND is_deleted = 0`);
    const row = result.recordset[0];
    if (!row) return null;
    return {
        id: row.id,
        postId: row.post_id,
        userId: row.user_id,
        content: row.content,
        createdAt: row.created_at,
    };
}

async function softDeleteComment(commentId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("comment_id", sql.Int, commentId)
        .query(`UPDATE dbo.CommunityPostComments
                SET is_deleted = 1
                WHERE id = @comment_id AND is_deleted = 0`);
    return result.rowsAffected[0] > 0;
}

async function findMemberProfile(userId) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("member_id", sql.Char(36), userId)
        .query(`SELECT
                    u.id,
                    u.full_name,
                    u.username,
                    u.avatar,
                    u.role,
                    u.createdAt,
                    post_cnt.cnt AS post_count,
                    like_cnt.cnt AS total_likes,
                    comment_cnt.cnt AS total_comments
                FROM dbo.Users u
                OUTER APPLY (
                    SELECT COUNT(*) AS cnt
                    FROM dbo.CommunityPosts p
                    WHERE p.user_id = u.id AND p.is_deleted = 0
                ) post_cnt
                OUTER APPLY (
                    SELECT COUNT(*) AS cnt
                    FROM dbo.CommunityPosts p
                    INNER JOIN dbo.CommunityPostLikes l ON l.post_id = p.id
                    WHERE p.user_id = u.id AND p.is_deleted = 0
                ) like_cnt
                OUTER APPLY (
                    SELECT COUNT(*) AS cnt
                    FROM dbo.CommunityPosts p
                    INNER JOIN dbo.CommunityPostComments c ON c.post_id = p.id
                    WHERE p.user_id = u.id AND p.is_deleted = 0 AND c.is_deleted = 0
                ) comment_cnt
                WHERE u.id = @member_id AND u.isDelete = 0 AND u.isVerified = 1`);
    const row = result.recordset[0];
    if (!row) return null;
    return {
        id: row.id,
        fullName: row.full_name,
        username: row.username,
        avatar: row.avatar,
        role: row.role,
        createdAt: row.createdAt,
        postCount: row.post_count,
        totalLikes: row.total_likes,
        totalComments: row.total_comments,
    };
}

async function getHighlights(viewerUserId = null) {
    const pool = await connectDB();

    const topicResult = await pool.request()
        .query(`SELECT topic, COUNT(*) AS cnt
                FROM dbo.CommunityPosts
                WHERE is_deleted = 0
                GROUP BY topic`);
    const topicCounts = {};
    for (const row of topicResult.recordset) {
        topicCounts[row.topic] = row.cnt;
    }

    const membersResult = await pool.request()
        .query(`SELECT TOP 3
                    u.id AS author_id,
                    u.full_name AS author_full_name,
                    u.username AS author_username,
                    u.avatar AS author_avatar,
                    u.role AS author_role,
                    COUNT(DISTINCT p.id) AS post_count,
                    COUNT(l.user_id) AS total_likes
                FROM dbo.CommunityPosts p
                INNER JOIN dbo.Users u ON u.id = p.user_id
                LEFT JOIN dbo.CommunityPostLikes l ON l.post_id = p.id
                WHERE p.is_deleted = 0 AND u.isDelete = 0
                GROUP BY u.id, u.full_name, u.username, u.avatar, u.role
                ORDER BY post_count DESC, total_likes DESC, u.id ASC`);
    const topMembers = membersResult.recordset.map((row) => ({
        ...mapAuthor(row),
        postCount: row.post_count,
        totalLikes: row.total_likes,
    }));

    const engagementOrder = `ORDER BY (like_cnt.cnt * 2 + comment_cnt.cnt) DESC, p.created_at DESC, p.id DESC
        OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY`;

    const recentResult = await viewerInput(pool.request(), viewerUserId)
        .query(`${POST_SELECT}
            WHERE p.is_deleted = 0
              AND p.created_at >= DATEADD(DAY, -7, SYSUTCDATETIME())
            ${engagementOrder}`);

    let featuredRow = recentResult.recordset[0];
    if (!featuredRow) {
        const allTimeResult = await viewerInput(pool.request(), viewerUserId)
            .query(`${POST_SELECT}
                WHERE p.is_deleted = 0
                ${engagementOrder}`);
        featuredRow = allTimeResult.recordset[0];
    }

    return {
        topicCounts,
        topMembers,
        featuredPost: featuredRow ? mapPost(featuredRow) : null,
    };
}

module.exports = {
    findActiveBookById,
    createPost,
    findPostById,
    findPosts,
    updatePost,
    softDeletePost,
    toggleLike,
    findCommentsByPostId,
    createComment,
    findCommentById,
    softDeleteComment,
    findMemberProfile,
    getHighlights,
};
