const branchService = require("../services/branchService");
const branchInventoryService = require("../services/branchInventoryService");
const { buildBranchScope } = require("../utils/branchScope");

async function getPublicAll(req, res, next) {
    try {
        const branches = await branchService.getPublicBranches();
        return res.status(200).json({
            status: "success",
            data: branches
        });
    } catch (error) {
        return next(error);
    }
}

async function getPublicById(req, res, next) {
    try {
        const branch = await branchService.getPublicBranchById(req.params.id);
        return res.status(200).json({
            status: "success",
            data: branch
        });
    } catch (error) {
        return next(error);
    }
}

async function adminGetAll(req, res, next) {
    try {
        const branches = await branchService.adminGetAllBranches();
        return res.status(200).json({
            status: "success",
            data: branches
        });
    } catch (error) {
        return next(error);
    }
}

async function adminGetById(req, res, next) {
    try {
        const branch = await branchService.adminGetBranchById(req.params.id);
        return res.status(200).json({
            status: "success",
            data: branch
        });
    } catch (error) {
        return next(error);
    }
}

async function adminCreate(req, res, next) {
    try {
        const branch = await branchService.adminCreateBranch(req.body);
        return res.status(201).json({
            status: "success",
            message: "Tạo chi nhánh thành công.",
            data: branch
        });
    } catch (error) {
        return next(error);
    }
}

async function adminUpdate(req, res, next) {
    try {
        const branch = await branchService.adminUpdateBranch(req.params.id, req.body);
        return res.status(200).json({
            status: "success",
            message: "Cập nhật chi nhánh thành công.",
            data: branch
        });
    } catch (error) {
        return next(error);
    }
}

async function adminDelete(req, res, next) {
    try {
        const branch = await branchService.adminDeleteBranch(req.params.id);
        return res.status(200).json({
            status: "success",
            message: "Xóa chi nhánh thành công.",
            data: branch
        });
    } catch (error) {
        return next(error);
    }
}

async function adminGetInventory(req, res, next) {
    try {
        const scope = buildBranchScope(req.user, req.params.id);
        const result = await branchInventoryService.getBranchInventory(scope.branchId, req.query);
        return res.status(200).json({
            status: "success",
            data: result
        });
    } catch (error) {
        return next(error);
    }
}

async function adminUpdateInventoryItem(req, res, next) {
    try {
        const scope = buildBranchScope(req.user, req.params.id);
        const result = await branchInventoryService.updateBranchBookStock(
            scope.branchId,
            req.params.bookId,
            req.body.quantity
        );
        return res.status(200).json({
            status: "success",
            message: "Cập nhật tồn kho chi nhánh thành công.",
            data: result
        });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    getPublicAll,
    getPublicById,
    adminGetAll,
    adminGetById,
    adminCreate,
    adminUpdate,
    adminDelete,
    adminGetInventory,
    adminUpdateInventoryItem
};
