const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");
const communityModel = require("../../src/models/communityModel");
const cloudinaryService = require("../../src/services/cloudinaryService");
const stubs = createStubManager();

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "33333333-3333-4333-8333-333333333333";

const pngSignature = Buffer.from([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52
]);
const pngFile = Buffer.concat([pngSignature, Buffer.alloc(24)]);
const pdfFile = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("not-an-image")]);

const uploadedImageUrl = "https://res.cloudinary.com/demo/image/upload/website/community/new.png";

afterEach(() => {
    stubs.restoreAll();
});

function token(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@test.com`, role });
}

function stubUser(id, role) {
    stubs.stub(userModel, "findStatusById", async (requestedId) => ({
        id: requestedId,
        role,
        isDelete: 0,
        isVerified: 1
    }));
}

function makePost(overrides = {}) {
    return {
        id: 1,
        userId: OWNER_ID,
        topic: "GENERAL",
        content: "Nội dung bài viết",
        imageUrl: null,
        bookId: null,
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z",
        author: { id: OWNER_ID, fullName: "Owner", username: "owner", avatar: null, role: "Customer" },
        book: null,
        likeCount: 0,
        commentCount: 0,
        isLiked: false,
        ...overrides,
    };
}

describe("API: Community posts and highlights", () => {
    it("serves posts and highlights publicly with the success envelope", async () => {
        stubs.stub(communityModel, "findPosts", async () => ({ posts: [makePost()], total: 1 }));
        stubs.stub(communityModel, "getHighlights", async () => ({
            topicCounts: { GENERAL: 1 },
            topMembers: [],
            featuredPost: makePost(),
        }));

        const postsResponse = await request(app).get("/api/community/posts?topic=ALL&sort=newest");
        assert.equal(postsResponse.status, 200);
        assert.equal(postsResponse.body.status, "success");
        assert.equal(postsResponse.body.data.total, 1);
        assert.equal(postsResponse.body.data.posts[0].id, 1);

        const highlightsResponse = await request(app).get("/api/community/highlights");
        assert.equal(highlightsResponse.status, 200);
        assert.equal(highlightsResponse.body.data.topics.length, 6);
        assert.equal(highlightsResponse.body.data.featuredPost.id, 1);
    });

    it("rejects scope=mine without a token and keeps public reads unauthenticated", async () => {
        stubs.stub(communityModel, "findPosts", async (params) => {
            assert.equal(params.viewerUserId, null);
            return { posts: [], total: 0 };
        });

        const mineResponse = await request(app).get("/api/community/posts?scope=mine");
        assert.equal(mineResponse.status, 401);
        assert.equal(mineResponse.body.message, "Vui lòng đăng nhập để xem bài viết của bạn.");

        const publicResponse = await request(app).get("/api/community/posts?scope=public");
        assert.equal(publicResponse.status, 200);
    });

    it("requires authentication to create a post", async () => {
        const response = await request(app)
            .post("/api/community/posts")
            .send({ topic: "GENERAL", content: "Không token" });
        assert.equal(response.status, 401);
    });

    it("creates a post from multipart payload and forwards the image buffer to Cloudinary", async () => {
        stubUser(OWNER_ID, "Customer");
        stubs.stub(communityModel, "findActiveBookById", async (bookId) => (
            bookId === 5 ? { id: 5, title: "Dune" } : null
        ));
        let persistArgs;
        stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => {
            persistArgs = { buffer, folder };
            return persist(uploadedImageUrl);
        });
        let createdWith;
        stubs.stub(communityModel, "createPost", async (args) => {
            createdWith = args;
            return makePost(args);
        });

        const response = await request(app)
            .post("/api/community/posts")
            .set("Authorization", `Bearer ${token(OWNER_ID, "Customer")}`)
            .field("payload", JSON.stringify({ topic: "BOOK_REVIEW", content: "Bài có ảnh", bookId: 5 }))
            .attach("imageFile", pngFile, { filename: "a.png", contentType: "image/png" });

        assert.equal(response.status, 201);
        assert.equal(response.body.status, "success");
        assert.equal(response.body.data.id, 1);
        assert.equal(persistArgs.folder, "website/community");
        assert.ok(Buffer.isBuffer(persistArgs.buffer));
        assert.equal(persistArgs.buffer.length, pngFile.length);
        assert.equal(createdWith.userId, OWNER_ID);
        assert.equal(createdWith.imageUrl, uploadedImageUrl);
        assert.equal(createdWith.bookId, 5);
    });

    it("rejects a mislabeled image file in the upload middleware before creating anything", async () => {
        stubUser(OWNER_ID, "Customer");
        let createAttempts = 0;
        stubs.stub(communityModel, "createPost", async () => {
            createAttempts += 1;
            return makePost();
        });

        const response = await request(app)
            .post("/api/community/posts")
            .set("Authorization", `Bearer ${token(OWNER_ID, "Customer")}`)
            .field("payload", JSON.stringify({ topic: "GENERAL", content: "Ảnh giả" }))
            .attach("imageFile", pdfFile, { filename: "evil.png", contentType: "image/png" });

        assert.equal(response.status, 400);
        assert.equal(createAttempts, 0);
    });

    it("lets only the owner edit a post", async () => {
        stubUser(OWNER_ID, "Customer");
        stubs.stub(communityModel, "findPostById", async () => makePost());
        stubs.stub(communityModel, "updatePost", async (postId, changes) => makePost({ ...changes }));

        const ownerResponse = await request(app)
            .patch("/api/community/posts/1")
            .set("Authorization", `Bearer ${token(OWNER_ID, "Customer")}`)
            .send({ content: "Chủ bài sửa" });
        assert.equal(ownerResponse.status, 200);
        assert.equal(ownerResponse.body.data.content, "Chủ bài sửa");

        stubUser(OTHER_ID, "Customer");
        const otherResponse = await request(app)
            .patch("/api/community/posts/1")
            .set("Authorization", `Bearer ${token(OTHER_ID, "Customer")}`)
            .send({ content: "Người khác sửa" });
        assert.equal(otherResponse.status, 403);
        assert.equal(otherResponse.body.message, "Bạn chỉ có thể chỉnh sửa bài viết của chính mình.");
    });

    it("lets the owner or an Admin delete a post but forbids other customers", async () => {
        stubs.stub(communityModel, "findPostById", async () => makePost());
        stubs.stub(communityModel, "softDeletePost", async () => true);

        stubUser(OTHER_ID, "Customer");
        const forbidden = await request(app)
            .delete("/api/community/posts/1")
            .set("Authorization", `Bearer ${token(OTHER_ID, "Customer")}`);
        assert.equal(forbidden.status, 403);
        assert.equal(forbidden.body.message, "Bạn chỉ có thể xóa bài viết của chính mình.");

        stubUser(ADMIN_ID, "Admin");
        const adminResponse = await request(app)
            .delete("/api/community/posts/1")
            .set("Authorization", `Bearer ${token(ADMIN_ID, "Admin")}`);
        assert.equal(adminResponse.status, 200);
        assert.deepEqual(adminResponse.body.data, { deleted: true, postId: 1 });
    });

    it("gates likes on authentication and returns the toggled state", async () => {
        const anonymous = await request(app).post("/api/community/posts/1/like");
        assert.equal(anonymous.status, 401);

        stubUser(OWNER_ID, "Customer");
        stubs.stub(communityModel, "toggleLike", async (postId, userId) => {
            assert.equal(postId, 1);
            assert.equal(userId, OWNER_ID);
            return { liked: true, likeCount: 3 };
        });
        const response = await request(app)
            .post("/api/community/posts/1/like")
            .set("Authorization", `Bearer ${token(OWNER_ID, "Customer")}`);
        assert.equal(response.status, 200);
        assert.deepEqual(response.body.data, { postId: 1, liked: true, likeCount: 3 });
    });

    it("lists comments publicly and creates comments for authenticated users", async () => {
        stubs.stub(communityModel, "findPostById", async () => makePost());
        stubs.stub(communityModel, "findCommentsByPostId", async () => ({
            comments: [{ id: 7, postId: 1, userId: OWNER_ID, content: "Bình luận", createdAt: "2026-12-19T00:00:00.000Z", author: { id: OWNER_ID } }],
            total: 1,
        }));

        const listResponse = await request(app).get("/api/community/posts/1/comments");
        assert.equal(listResponse.status, 200);
        assert.equal(listResponse.body.data.total, 1);
        assert.equal(listResponse.body.data.comments[0].id, 7);
        assert.equal(listResponse.body.data.totalPages, 1);

        stubUser(OTHER_ID, "Customer");
        stubs.stub(communityModel, "createComment", async (args) => ({
            id: 8, postId: args.postId, userId: args.userId, content: args.content, author: { id: OTHER_ID },
        }));
        const createResponse = await request(app)
            .post("/api/community/posts/1/comments")
            .set("Authorization", `Bearer ${token(OTHER_ID, "Customer")}`)
            .send({ content: "Bình luận mới" });
        assert.equal(createResponse.status, 201);
        assert.equal(createResponse.body.data.content, "Bình luận mới");

        const invalidComment = await request(app)
            .post("/api/community/posts/1/comments")
            .set("Authorization", `Bearer ${token(OTHER_ID, "Customer")}`)
            .send({ content: "   " });
        assert.equal(invalidComment.status, 400);
    });

    it("restricts comment deletion to the owner or an Admin", async () => {
        stubs.stub(communityModel, "findCommentById", async (commentId) => (
            commentId === 7 ? { id: 7, postId: 1, userId: OWNER_ID, content: "Bình luận" } : null
        ));
        stubs.stub(communityModel, "softDeleteComment", async () => true);

        stubUser(OTHER_ID, "Customer");
        const forbidden = await request(app)
            .delete("/api/community/comments/7")
            .set("Authorization", `Bearer ${token(OTHER_ID, "Customer")}`);
        assert.equal(forbidden.status, 403);
        assert.equal(forbidden.body.message, "Bạn chỉ có thể xóa bình luận của chính mình.");

        stubUser(OWNER_ID, "Customer");
        const ownerResponse = await request(app)
            .delete("/api/community/comments/7")
            .set("Authorization", `Bearer ${token(OWNER_ID, "Customer")}`);
        assert.equal(ownerResponse.status, 200);
        assert.deepEqual(ownerResponse.body.data, { deleted: true, commentId: 7 });

        stubUser(ADMIN_ID, "Admin");
        const adminResponse = await request(app)
            .delete("/api/community/comments/7")
            .set("Authorization", `Bearer ${token(ADMIN_ID, "Admin")}`);
        assert.equal(adminResponse.status, 200);
    });

    it("returns only public member fields from GET /members/:userId", async () => {
        stubs.stub(communityModel, "findMemberProfile", async (userId) => (
            userId === OWNER_ID
                ? {
                    id: OWNER_ID,
                    fullName: "Owner",
                    username: "owner",
                    avatar: null,
                    role: "Customer",
                    createdAt: "2026-01-01T00:00:00.000Z",
                    postCount: 3,
                    totalLikes: 9,
                    totalComments: 4,
                }
                : null
        ));

        const response = await request(app).get(`/api/community/members/${OWNER_ID}`);
        assert.equal(response.status, 200);
        assert.equal(response.body.status, "success");
        assert.deepEqual(Object.keys(response.body.data).sort(), [
            "avatar", "createdAt", "fullName", "id", "postCount", "role", "totalComments", "totalLikes", "username",
        ]);
        assert.equal(response.body.data.email, undefined);
        assert.equal(response.body.data.phone, undefined);
        assert.equal(response.body.data.phone_number, undefined);
        assert.equal(response.body.data.address, undefined);
        assert.equal(response.body.data.cccd, undefined);
        assert.equal(response.body.data.password, undefined);
    });

    it("rejects malformed member ids with 400 and unknown members with 404", async () => {
        const bad = await request(app).get("/api/community/members/not-a-uuid");
        assert.equal(bad.status, 400);
        assert.equal(bad.body.message, "Mã thành viên không hợp lệ.");

        stubs.stub(communityModel, "findMemberProfile", async () => null);
        const missing = await request(app).get(`/api/community/members/${OTHER_ID}`);
        assert.equal(missing.status, 404);
        assert.equal(missing.body.message, "Không tìm thấy thành viên.");
    });

    it("filters the public feed by authorId and rejects a non-uuid authorId", async () => {
        let received;
        stubs.stub(communityModel, "findPosts", async (params) => {
            received = params;
            return { posts: [makePost()], total: 1 };
        });

        const response = await request(app).get(`/api/community/posts?authorId=${OWNER_ID}`);
        assert.equal(response.status, 200);
        assert.equal(received.authorId, OWNER_ID);
        assert.equal(response.body.data.total, 1);
        assert.equal(response.body.data.posts[0].userId, OWNER_ID);

        const bad = await request(app).get("/api/community/posts?authorId=1+OR+1%3D1");
        assert.equal(bad.status, 400);
        assert.equal(bad.body.message, "Mã thành viên không hợp lệ.");
    });
});
