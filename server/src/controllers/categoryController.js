const categoryService = require("../services/categoryService");
const categoryModel = require("../models/categoryModel");
const auditLogService = require("../services/auditLogService");

function categorySnapshot(category) {
    if (!category) return null;
    return { id: category.id, name: category.name, description: category.description, image: category.image, isDelete: category.isDelete };
}

async function create(req, res) {
    const category = await categoryService.createCategory(req.body, { imageBuffer: req.file?.buffer });
    await auditLogService.recordBestEffort(req, { action: "CREATE_CATEGORY", entityType: "CATEGORY", entityId: category.id, afterData: categorySnapshot(category) });
    res.status(201).json(category);
}

async function update(req, res) {
    const beforeCategory = await categoryService.getCategoryById(req.params.id);
    const category = await categoryService.updateCategory(req.params.id, req.body, { imageBuffer: req.file?.buffer });
    await auditLogService.recordBestEffort(req, { action: "UPDATE_CATEGORY", entityType: "CATEGORY", entityId: category.id, beforeData: categorySnapshot(beforeCategory), afterData: categorySnapshot(category) });
    res.json(category);
}

async function changeStatus(req, res) {
    const { isDelete } = req.body;
    const normalizedIsDelete = isDelete === true || isDelete === 1 || isDelete === "1";
    if (![true, false, 0, 1, "0", "1"].includes(isDelete)) {
        return res.status(400).json({ message: "Trạng thái isDelete không hợp lệ." });
    }
    const beforeCategory = await categoryModel.findById(req.params.id, { includeDeleted: true });
    const category = normalizedIsDelete
        ? await categoryService.softDeleteCategory(req.params.id)
        : await categoryService.restoreCategory(req.params.id);
    await auditLogService.recordBestEffort(req, { action: normalizedIsDelete ? "ARCHIVE_CATEGORY" : "RESTORE_CATEGORY", entityType: "CATEGORY", entityId: category.id, beforeData: categorySnapshot(beforeCategory), afterData: categorySnapshot(category) });
    res.json(category);
}

async function getAll(req, res) {
    const categories = await categoryService.getAdminCategories();
    res.json(categories);
}

async function getById(req, res) {
    const category = await categoryService.getCategoryById(req.params.id);
    res.json(category);
}

async function getPublicAll(req, res) {
    const categories = await categoryService.getPublicCategories();
    res.json(categories);
}

async function getPublicById(req, res) {
    const category = await categoryService.getPublicCategoryById(req.params.id);
    res.json(category);
}

module.exports = {
    create,
    update,
    changeStatus,
    getAll,
    getById,
    getPublicAll,
    getPublicById,
};
