const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const communityService = require("../../src/services/communityService");
const communityModel = require("../../src/models/communityModel");
const cloudinaryService = require("../../src/services/cloudinaryService");

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

function makePost(overrides = {}) {
    return {
        id: 1,
        userId: OWNER_ID,
        topic: "GENERAL",
        content: "Nội dung bài viết",
        imageUrl: "https://res.cloudinary.com/demo/image/upload/website/community/old.png",
        bookId: null,
        createdAt: new Date("2026-12-19T00:00:00Z"),
        updatedAt: new Date("2026-12-19T00:00:00Z"),
        author: { id: OWNER_ID, fullName: "Owner", username: "owner", avatar: null, role: "Customer" },
        book: null,
        likeCount: 0,
        commentCount: 0,
        isLiked: false,
        ...overrides,
    };
}

function stubPersist(stubs, calls) {
    stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => {
        calls.push({ buffer, folder });
        return persist("https://res.cloudinary.com/demo/image/upload/website/community/new.png");
    });
}

test("listPosts rejects scope=mine without a viewer", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());

    await assert.rejects(
        communityService.listPosts({ scope: "mine", viewerUserId: null }),
        (error) => error.statusCode === 401
            && error.message === "Vui lòng đăng nhập để xem bài viết của bạn."
    );
});

test("listPosts rejects invalid sort, topic and pagination bounds", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let modelCalls = 0;
    stubs.stub(communityModel, "findPosts", async () => {
        modelCalls += 1;
        return { posts: [], total: 0 };
    });

    const invalidCases = [
        { params: { sort: "popularity" }, message: "Kiểu sắp xếp bài viết không hợp lệ." },
        { params: { topic: "NOT_A_TOPIC" }, message: "Chủ đề bài viết không hợp lệ." },
        { params: { page: 0 }, message: "Trang không hợp lệ." },
        { params: { page: 1001 }, message: "Trang không hợp lệ." },
        { params: { limit: 51 }, message: "Số bài mỗi trang không hợp lệ." },
        { params: { limit: "abc" }, message: "Số bài mỗi trang không hợp lệ." },
    ];
    for (const { params, message } of invalidCases) {
        await assert.rejects(
            communityService.listPosts(params),
            (error) => error.statusCode === 400 && error.message === message,
            `${JSON.stringify(params)} must be rejected`
        );
    }
    assert.equal(modelCalls, 0);
});

test("listPosts maps ALL topic to null and scope=mine to authorId", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let received;
    stubs.stub(communityModel, "findPosts", async (params) => {
        received = params;
        return { posts: [makePost()], total: 11 };
    });

    const allResult = await communityService.listPosts({ topic: "ALL", search: "sách" });
    assert.equal(received.topic, null);
    assert.equal(received.authorId, null);
    assert.equal(allResult.totalPages, 2);
    assert.equal(allResult.page, 1);
    assert.equal(allResult.limit, 10);

    const mineResult = await communityService.listPosts({ scope: "mine", viewerUserId: OWNER_ID });
    assert.equal(mineResult.total, 11);
    assert.equal(received.authorId, OWNER_ID);
    assert.equal(received.viewerUserId, OWNER_ID);

    await communityService.listPosts({ topic: "BOOK_REVIEW" });
    assert.equal(received.topic, "BOOK_REVIEW");
});

test("listPosts validates and forwards authorId while scope=mine keeps the viewer", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let received;
    stubs.stub(communityModel, "findPosts", async (params) => {
        received = params;
        return { posts: [], total: 0 };
    });

    await assert.rejects(
        communityService.listPosts({ authorId: "1 OR 1=1" }),
        (error) => error.statusCode === 400 && error.message === "Mã thành viên không hợp lệ."
    );
    await assert.rejects(
        communityService.listPosts({ authorId: 12345 }),
        (error) => error.statusCode === 400 && error.message === "Mã thành viên không hợp lệ."
    );

    await communityService.listPosts({ authorId: OTHER_ID });
    assert.equal(received.authorId, OTHER_ID);

    await communityService.listPosts({ scope: "mine", viewerUserId: OWNER_ID, authorId: OTHER_ID });
    assert.equal(received.authorId, OWNER_ID);
});

test("getMemberProfile validates the uuid, forwards to the model and 404s on unknown members", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let lookups = 0;
    stubs.stub(communityModel, "findMemberProfile", async (userId) => {
        lookups += 1;
        if (userId !== OWNER_ID) return null;
        return {
            id: OWNER_ID,
            fullName: "Owner",
            username: "owner",
            avatar: null,
            role: "Customer",
            createdAt: new Date("2026-01-01T00:00:00Z"),
            postCount: 3,
            totalLikes: 9,
            totalComments: 4,
        };
    });

    await assert.rejects(
        communityService.getMemberProfile("not-a-uuid"),
        (error) => error.statusCode === 400 && error.message === "Mã thành viên không hợp lệ."
    );
    assert.equal(lookups, 0);

    await assert.rejects(
        communityService.getMemberProfile(OTHER_ID),
        (error) => error.statusCode === 404 && error.message === "Không tìm thấy thành viên."
    );

    const profile = await communityService.getMemberProfile(` ${OWNER_ID} `);
    assert.deepEqual(Object.keys(profile).sort(), [
        "avatar", "createdAt", "fullName", "id", "postCount", "role", "totalComments", "totalLikes", "username",
    ]);
    assert.equal(profile.postCount, 3);
    assert.equal(lookups, 2);
});

test("getHighlights returns all six topics with counts even when empty", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let viewer;
    stubs.stub(communityModel, "getHighlights", async (viewerUserId) => {
        viewer = viewerUserId;
        return {
            topicCounts: { GENERAL: 3 },
            topMembers: [{ id: OWNER_ID }],
            featuredPost: makePost(),
        };
    });

    const result = await communityService.getHighlights(OWNER_ID);
    assert.equal(viewer, OWNER_ID);
    assert.equal(result.topics.length, 6);
    const byCode = Object.fromEntries(result.topics.map((topic) => [topic.code, topic]));
    assert.equal(byCode.GENERAL.count, 3);
    assert.ok(byCode.GENERAL.label);
    for (const code of ["BOOK_REVIEW", "BOOK_RECOMMENDATION", "FAVORITE_QUOTE", "READING_CORNER", "QA"]) {
        assert.equal(byCode[code].count, 0);
    }
    assert.deepEqual(result.topMembers, [{ id: OWNER_ID }]);
    assert.equal(result.featuredPost.id, 1);
});

test("createPost rejects bad topic, empty or oversized content before touching Cloudinary", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const persistCalls = [];
    stubPersist(stubs, persistCalls);

    await assert.rejects(
        communityService.createPost(OWNER_ID, { topic: "NOPE", content: "abc", imageBuffer: Buffer.from("x") }),
        (error) => error.statusCode === 400 && error.message === "Chủ đề bài viết không hợp lệ."
    );
    await assert.rejects(
        communityService.createPost(OWNER_ID, { topic: "GENERAL", content: "   ", imageBuffer: Buffer.from("x") }),
        (error) => error.statusCode === 400
    );
    await assert.rejects(
        communityService.createPost(OWNER_ID, { topic: "GENERAL", content: "x".repeat(3001), imageBuffer: Buffer.from("x") }),
        (error) => error.statusCode === 400
    );
    await assert.equal(persistCalls.length, 0);
});

test("createPost rejects a missing book with 404 before touching Cloudinary", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const persistCalls = [];
    stubPersist(stubs, persistCalls);
    stubs.stub(communityModel, "findActiveBookById", async () => null);

    await assert.rejects(
        communityService.createPost(OWNER_ID, { topic: "BOOK_REVIEW", content: "Dune hay", bookId: 999, imageBuffer: Buffer.from("x") }),
        (error) => error.statusCode === 404
            && error.message === "Sách đính kèm không tồn tại hoặc đã ngừng bán."
    );
    assert.equal(persistCalls.length, 0);
});

test("createPost uploads the image then persists trimmed content with book and folder", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const persistCalls = [];
    stubPersist(stubs, persistCalls);
    stubs.stub(communityModel, "findActiveBookById", async (bookId) => (bookId === 5 ? { id: 5, title: "Dune" } : null));
    let received;
    stubs.stub(communityModel, "createPost", async (args) => {
        received = args;
        return makePost(args);
    });

    const imageBuffer = Buffer.from("png-bytes");
    const post = await communityService.createPost(OWNER_ID, {
        topic: "BOOK_REVIEW",
        content: "  Bài review có ảnh  ",
        bookId: 5,
        imageBuffer,
    });

    assert.equal(persistCalls.length, 1);
    assert.equal(persistCalls[0].buffer, imageBuffer);
    assert.equal(persistCalls[0].folder, "website/community");
    assert.equal(received.userId, OWNER_ID);
    assert.equal(received.content, "Bài review có ảnh");
    assert.equal(received.bookId, 5);
    assert.equal(received.imageUrl, "https://res.cloudinary.com/demo/image/upload/website/community/new.png");
    assert.equal(post.id, 1);
});

test("updatePost returns 404 for a missing post and 403 for a non-owner without uploading", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const persistCalls = [];
    stubPersist(stubs, persistCalls);
    stubs.stub(communityModel, "findPostById", async (postId) => (postId === 1 ? makePost() : null));

    await assert.rejects(
        communityService.updatePost(OWNER_ID, 99, { content: "abc" }),
        (error) => error.statusCode === 404 && error.message === "Không tìm thấy bài viết."
    );
    await assert.rejects(
        communityService.updatePost(OTHER_ID, 1, { content: "abc", imageBuffer: Buffer.from("x") }),
        (error) => error.statusCode === 403
            && error.message === "Bạn chỉ có thể chỉnh sửa bài viết của chính mình."
    );
    assert.equal(persistCalls.length, 0);
});

test("updatePost uploads a new image for the owner and passes viewerUserId to the model", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const persistCalls = [];
    stubPersist(stubs, persistCalls);
    stubs.stub(communityModel, "findPostById", async () => makePost());
    let updateArgs;
    stubs.stub(communityModel, "updatePost", async (...args) => {
        updateArgs = args;
        return makePost({ content: args[1].content });
    });

    const imageBuffer = Buffer.from("png");
    const post = await communityService.updatePost(OWNER_ID, 1, {
        content: " Nội dung mới ",
        bookId: null,
        imageBuffer,
    });

    assert.equal(post.content, "Nội dung mới");
    assert.equal(persistCalls[0].folder, "website/community");
    assert.deepEqual(updateArgs[0], 1);
    assert.equal(updateArgs[1].content, "Nội dung mới");
    assert.equal(updateArgs[1].bookId, null);
    assert.equal(updateArgs[1].imageUrl, "https://res.cloudinary.com/demo/image/upload/website/community/new.png");
    assert.equal(updateArgs[2], OWNER_ID);
});

test("updatePost keeps the image without removeImage, clears it with removeImage", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubs.stub(communityModel, "findPostById", async () => makePost());
    let updateArgs;
    stubs.stub(communityModel, "updatePost", async (...args) => {
        updateArgs = args;
        return makePost();
    });

    await communityService.updatePost(OWNER_ID, 1, { content: "Chỉ sửa chữ" });
    assert.equal(updateArgs[1].imageUrl, makePost().imageUrl);
    assert.equal(updateArgs[1].bookId, undefined);

    await communityService.updatePost(OWNER_ID, 1, { removeImage: true });
    assert.equal(updateArgs[1].imageUrl, null);
});

test("deletePost allows the owner and Admin, forbids others, and 404s on missing posts", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubs.stub(communityModel, "findPostById", async (postId) => (postId === 1 ? makePost() : null));
    let softDeleted;
    stubs.stub(communityModel, "softDeletePost", async (postId) => {
        softDeleted = postId;
        return true;
    });

    const ownerResult = await communityService.deletePost(OWNER_ID, "Customer", "1");
    assert.deepEqual(ownerResult, { deleted: true, postId: 1 });
    assert.equal(softDeleted, 1);

    const adminResult = await communityService.deletePost(OTHER_ID, "Admin", 1);
    assert.equal(adminResult.deleted, true);

    await assert.rejects(
        communityService.deletePost(OTHER_ID, "Customer", 1),
        (error) => error.statusCode === 403
            && error.message === "Bạn chỉ có thể xóa bài viết của chính mình."
    );
    await assert.rejects(
        communityService.deletePost(OWNER_ID, "Customer", 99),
        (error) => error.statusCode === 404
    );
});

test("toggleLike maps missing posts to 404 and forwards the like state", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubs.stub(communityModel, "toggleLike", async (postId, userId) => {
        if (postId === 99) return null;
        return { liked: true, likeCount: 4 };
    });

    const result = await communityService.toggleLike(OWNER_ID, 5);
    assert.deepEqual(result, { postId: 5, liked: true, likeCount: 4 });

    await assert.rejects(
        communityService.toggleLike(OWNER_ID, 99),
        (error) => error.statusCode === 404 && error.message === "Không tìm thấy bài viết."
    );
    await assert.rejects(
        communityService.toggleLike(OWNER_ID, "abc"),
        (error) => error.statusCode === 400
    );
});

test("listComments 404s on a missing post and paginates otherwise", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubs.stub(communityModel, "findPostById", async (postId) => (postId === 1 ? makePost() : null));
    let listArgs;
    stubs.stub(communityModel, "findCommentsByPostId", async (...args) => {
        listArgs = args;
        return { comments: [], total: 45 };
    });

    const result = await communityService.listComments("1", { page: 2, limit: 20 });
    assert.deepEqual(listArgs, [1, { page: 2, limit: 20 }]);
    assert.deepEqual(result, { comments: [], total: 45, page: 2, limit: 20, totalPages: 3 });

    await assert.rejects(
        communityService.listComments(99),
        (error) => error.statusCode === 404
    );
    await assert.rejects(
        communityService.listComments("1", { limit: 51 }),
        (error) => error.statusCode === 400 && error.message === "Số bình luận mỗi trang không hợp lệ."
    );
});

test("createComment validates content and post existence before inserting", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let postLookups = 0;
    stubs.stub(communityModel, "findPostById", async (postId) => {
        postLookups += 1;
        return postId === 1 ? makePost() : null;
    });
    let received;
    stubs.stub(communityModel, "createComment", async (args) => {
        received = args;
        return { id: 7, postId: args.postId, userId: args.userId, content: args.content };
    });

    await assert.rejects(
        communityService.createComment(OWNER_ID, 1, { content: "  " }),
        (error) => error.statusCode === 400
    );
    await assert.rejects(
        communityService.createComment(OWNER_ID, 1, { content: "x".repeat(1001) }),
        (error) => error.statusCode === 400
    );
    assert.equal(postLookups, 0);

    await assert.rejects(
        communityService.createComment(OWNER_ID, 99, { content: "ok" }),
        (error) => error.statusCode === 404 && error.message === "Không tìm thấy bài viết."
    );

    const comment = await communityService.createComment(OWNER_ID, 1, { content: "  Bình luận  " });
    assert.equal(comment.id, 7);
    assert.equal(received.content, "Bình luận");
    assert.equal(received.postId, 1);
    assert.equal(received.userId, OWNER_ID);
});

test("deleteComment allows the owner and Admin, forbids others, and 404s on missing comments", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubs.stub(communityModel, "findCommentById", async (commentId) => (
        commentId === 7 ? { id: 7, postId: 1, userId: OWNER_ID, content: "abc" } : null
    ));
    let softDeleted;
    stubs.stub(communityModel, "softDeleteComment", async (commentId) => {
        softDeleted = commentId;
        return true;
    });

    assert.deepEqual(await communityService.deleteComment(OWNER_ID, "Customer", "7"), { deleted: true, commentId: 7 });
    assert.equal(softDeleted, 7);

    assert.equal((await communityService.deleteComment(OTHER_ID, "Admin", 7)).deleted, true);

    await assert.rejects(
        communityService.deleteComment(OTHER_ID, "Customer", 7),
        (error) => error.statusCode === 403
            && error.message === "Bạn chỉ có thể xóa bình luận của chính mình."
    );
    await assert.rejects(
        communityService.deleteComment(OWNER_ID, "Customer", 99),
        (error) => error.statusCode === 404 && error.message === "Không tìm thấy bình luận."
    );
});
