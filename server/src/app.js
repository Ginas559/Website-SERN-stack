const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { clientUrl, trustProxy } = require("./config/config");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const webRoutes = require("./routes/webRoutes");
const bookRoutes = require("./routes/bookRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const clientBookRoutes = require("./routes/clientBookRoutes");
const cartRoutes = require("./routes/cartRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const orderRoutes = require("./routes/orderRoutes");
const shipperRoutes = require("./routes/shipperRoutes");
const clientCategoryRoutes = require("./routes/clientCategoryRoutes");
const discountRoutes = require("./routes/discountRoutes");
const adminDiscountRoutes = require("./routes/adminDiscountRoutes");
const flashSaleRoutes = require("./routes/flashSaleRoutes");
const adminStorePolicyRoutes = require("./routes/adminStorePolicyRoutes");
const adminUserRoutes = require("./routes/adminUserRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const statisticsRoutes = require("./routes/statisticsRoutes");
const shippingRoutes = require("./routes/shippingRoutes");
const branchRoutes = require("./routes/branchRoutes");
const auditLogRoutes = require("./routes/auditLogRoutes");
const chatRoutes = require("./routes/chatRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const communityRoutes = require("./routes/communityRoutes");
const errorHandler = require("./middleware/errorMiddleware");

const app = express();

// So req.ip is the real client behind Nginx; rate limiters key on it.
app.set("trust proxy", trustProxy);

app.use(cors({ origin: clientUrl, credentials: true }));
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

app.get("/", (req, res) =>
    res.json({ message: "SERN Bookstore Backend is running." })
);
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/users", webRoutes);

app.use("/api/admin/books", bookRoutes);
app.use("/api/admin/categories", categoryRoutes);
app.use("/api/books", clientBookRoutes);
app.use("/api/categories", clientCategoryRoutes);

app.use("/api/admin/discounts", adminDiscountRoutes);
app.use("/api/admin/flash-sales", flashSaleRoutes);
app.use("/api/discounts", discountRoutes);
app.use("/api/admin/store-policies", adminStorePolicyRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/statistics", statisticsRoutes);
app.use("/api/branches", branchRoutes.publicRouter);
app.use("/api/admin/branches", branchRoutes.adminRouter);
app.use("/api/admin/audit-logs", auditLogRoutes);

app.use("/api/admin/orders", (req, res, next) => {
    req.url = `/admin${req.url === "/" ? "" : req.url}`;
    orderRoutes(req, res, next);
});
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/shipper", shipperRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/community", communityRoutes);
app.use("/api/payment", orderRoutes);
app.use("/api/shipping", shippingRoutes);
app.use("/api", reviewRoutes);

app.use((req, res) =>
    res.status(404).json({ message: "Không tìm thấy endpoint." })
);
app.use(errorHandler);

module.exports = app;