const express = require("express");
const controller = require("../controllers/communityController");
const { protect, optionalAuth } = require("../middleware/authMiddleware");
const { imageUploadMiddleware } = require("../middleware/imageUploadMiddleware");

const router = express.Router();

router.get("/posts", optionalAuth, controller.listPosts);
router.get("/highlights", optionalAuth, controller.getHighlights);
router.get("/members/:userId", optionalAuth, controller.getMemberProfile);
router.post("/posts", protect, imageUploadMiddleware, controller.createPost);
router.patch("/posts/:id", protect, imageUploadMiddleware, controller.updatePost);
router.delete("/posts/:id", protect, controller.deletePost);
router.post("/posts/:id/like", protect, controller.toggleLike);
router.get("/posts/:id/comments", optionalAuth, controller.listComments);
router.post("/posts/:id/comments", protect, controller.createComment);
router.delete("/comments/:commentId", protect, controller.deleteComment);

module.exports = router;
