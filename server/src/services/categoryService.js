const categoryModel = require("../models/categoryModel");
const cloudinaryService = require("./cloudinaryService");
const AppError = require("../utils/AppError");

const CATEGORY_NAME_INDEX = "UX_categories_active_name";
const MAX_INT32 = 2147483647;

function validateCategoryId(id) {
    const categoryId = Number(id);
    if (!Number.isInteger(categoryId) || categoryId <= 0 || categoryId > MAX_INT32) {
        throw new AppError("ID thể loại không hợp lệ.", 400);
    }
    return categoryId;
}

function isCategoryDuplicateError(error) {
    return (error?.number === 2601 || error?.number === 2627)
        && typeof error.message === "string"
        && error.message.includes(CATEGORY_NAME_INDEX);
}

function handleCategoryWriteError(error) {
    if (isCategoryDuplicateError(error)) {
        throw new AppError("Tên thể loại đã tồn tại.", 409, error);
    }
    throw error;
}

function normalizeOptionalText(value, fieldName) {
    if (value === undefined || value === null) return value;
    if (typeof value !== "string") {
        throw new AppError(`${fieldName} không hợp lệ.`, 400);
    }
    return value.trim();
}

async function createCategory({ name, description, image }, { imageBuffer } = {}) {
    if (typeof name !== "string") {
        throw new AppError("Tên thể loại không hợp lệ.", 400);
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
        throw new AppError("Tên thể loại không được để trống.", 400);
    }

    const existingCategory = await categoryModel.findByName(trimmedName);
    if (existingCategory) {
        throw new AppError("Thể loại đã tồn tại.", 409);
    }

    try {
        return await cloudinaryService.persistUploadedImage(
            imageBuffer,
            "website/categories",
            (uploadedImageUrl) => categoryModel.create({
                name: trimmedName,
                description: normalizeOptionalText(description, "Mô tả thể loại") || null,
                image: uploadedImageUrl || normalizeOptionalText(image, "Ảnh thể loại") || null,
            })
        );
    } catch (error) {
        handleCategoryWriteError(error);
    }
}

async function updateCategory(id, { name, description, image }, { imageBuffer } = {}) {
    const category = await categoryModel.findById(id);
    if (!category) {
        throw new AppError("Không tìm thấy thể loại.", 404);
    }

    let trimmedName;
    if (name !== undefined) {
        if (typeof name !== "string") {
            throw new AppError("Tên thể loại không hợp lệ.", 400);
        }
        trimmedName = name.trim();
        if (!trimmedName) {
            throw new AppError("Tên thể loại không được để trống.", 400);
        }

        const existingCategory = await categoryModel.findByName(trimmedName);
        if (existingCategory && Number(existingCategory.id) !== Number(id)) {
            throw new AppError("Tên thể loại đã được sử dụng.", 409);
        }
    }

    let updatedCategory;
    try {
        updatedCategory = await cloudinaryService.persistUploadedImage(
            imageBuffer,
            "website/categories",
            async (uploadedImageUrl) => {
                const result = await categoryModel.update(id, {
                    name: trimmedName,
                    description: normalizeOptionalText(description, "Mô tả thể loại"),
                    image: uploadedImageUrl || normalizeOptionalText(image, "Ảnh thể loại"),
                });
                if (!result) {
                    throw new AppError("Trạng thái thể loại đã thay đổi, vui lòng thử lại.", 409);
                }
                return result;
            }
        );
    } catch (error) {
        handleCategoryWriteError(error);
    }

    if (!updatedCategory) {
        throw new AppError("Trạng thái thể loại đã thay đổi, vui lòng thử lại.", 409);
    }
    return updatedCategory;
}

async function softDeleteCategory(id) {
    const category = await categoryModel.findById(id);
    if (!category) {
        throw new AppError("Không tìm thấy thể loại.", 404);
    }

    const deletedCategory = await categoryModel.softDelete(id);
    if (!deletedCategory) {
        throw new AppError("Trạng thái thể loại đã thay đổi, vui lòng thử lại.", 409);
    }
    return deletedCategory;
}

async function restoreCategory(id) {
    const category = await categoryModel.findById(id, { includeDeleted: true });
    if (!category) {
        throw new AppError("Không tìm thấy thể loại.", 404);
    }

    let restoredCategory;
    try {
        restoredCategory = await categoryModel.restore(id);
    } catch (error) {
        handleCategoryWriteError(error);
    }

    if (!restoredCategory) {
        throw new AppError("Trạng thái thể loại đã thay đổi, vui lòng thử lại.", 409);
    }
    return restoredCategory;
}

async function getAdminCategories() {
    const categories = await categoryModel.findAll({ includeDeleted: true });
    return await Promise.all(
        categories.map(async (cat) => {
            const bookCount = await categoryModel.countBooks(cat.id);
            return {
                ...cat,
                bookCount,
            };
        })
    );
}

async function getPublicCategories() {
    return await categoryModel.findPublicAll();
}

async function getPublicCategoryById(id) {
    const categoryId = validateCategoryId(id);
    const category = await categoryModel.findPublicById(categoryId);
    if (!category) {
        throw new AppError("Không tìm thấy thể loại.", 404);
    }
    return category;
}

async function getCategoryById(id) {
    const category = await categoryModel.findById(id);
    if (!category) {
        throw new AppError("Không tìm thấy thể loại.", 404);
    }
    const bookCount = await categoryModel.countBooks(id);
    return {
        ...category,
        bookCount,
    };
}

module.exports = {
    createCategory,
    updateCategory,
    softDeleteCategory,
    restoreCategory,
    getPublicCategories,
    getPublicCategoryById,
    getAdminCategories,
    getCategoryById,
};
