const statisticsService = require("../services/statisticsService");

async function getOverview(req, res) {
    const branchId = req.scopedBranchId ?? (req.query.branchId ? Number(req.query.branchId) : null);
    const data = await statisticsService.getOverview({ branchId });
    res.json(data);
}

async function getRevenueChart(req, res) {
    const { timeRange, startDate, endDate, groupBy } = req.query;
    const branchId = req.scopedBranchId ?? (req.query.branchId ? Number(req.query.branchId) : null);
    const data = await statisticsService.getRevenueChart({ timeRange, startDate, endDate, groupBy, branchId });
    res.json(data);
}

async function getTopBooks(req, res) {
    const { limit } = req.query;
    const data = await statisticsService.getTopBooks({ limit });
    res.json(data);
}

async function getCategoryDistribution(req, res) {
    const data = await statisticsService.getCategoryDistribution();
    res.json(data);
}

async function getPromotionAnalytics(req, res) {
    const { timeRange, startDate, endDate } = req.query;
    const data = await statisticsService.getPromotionAnalytics({ timeRange, startDate, endDate });
    res.json(data);
}

async function getReviewAnalytics(req, res) {
    const { limit } = req.query;
    const data = await statisticsService.getReviewAnalytics({ limit });
    res.json(data);
}

async function getDashboardSummary(req, res) {
    const { timeRange, startDate, endDate, groupBy } = req.query;
    const branchId = req.scopedBranchId ?? (req.query.branchId ? Number(req.query.branchId) : null);
    const data = await statisticsService.getDashboardSummary({ timeRange, startDate, endDate, groupBy, branchId });
    res.json(data);
}

module.exports = {
    getOverview,
    getRevenueChart,
    getTopBooks,
    getCategoryDistribution,
    getPromotionAnalytics,
    getReviewAnalytics,
    getDashboardSummary
};

