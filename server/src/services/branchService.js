const branchModel = require("../models/branchModel");
const AppError = require("../utils/AppError");
const { HCM_PROVINCE_ID } = require("../utils/shippingZone");

function normalizeOptionalString(value) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed : null;
}

function normalizeRequiredString(value, label) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) {
        throw new AppError(`${label} không được để trống.`, 400);
    }
    return trimmed;
}

function assertHcmProvince(provinceId) {
    if (Number(provinceId) !== HCM_PROVINCE_ID) {
        throw new AppError("Hiện tại hệ thống chỉ hỗ trợ chi nhánh trong TP. Hồ Chí Minh.", 400);
    }
}

async function getPublicBranches() {
    return branchModel.findAll({ activeOnly: true });
}

async function getPublicBranchById(id) {
    const branch = await branchModel.findById(id, { includeDeleted: false });
    if (!branch || !branch.is_active) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }
    return branch;
}

async function adminGetAllBranches() {
    return branchModel.findAll({ activeOnly: false });
}

async function adminGetBranchById(id) {
    const branch = await branchModel.findById(id, { includeDeleted: false });
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }
    return branch;
}

async function adminCreateBranch(payload = {}) {
    const code = normalizeRequiredString(payload.code, "Mã chi nhánh").toUpperCase();
    const name = normalizeRequiredString(payload.name, "Tên chi nhánh");
    const address = normalizeRequiredString(payload.address, "Địa chỉ chi nhánh");
    const provinceId = payload.provinceId !== undefined && payload.provinceId !== null
        ? Number(payload.provinceId)
        : HCM_PROVINCE_ID;
    assertHcmProvince(provinceId);

    const districtId = Number(payload.districtId);
    if (!Number.isInteger(districtId) || districtId <= 0) {
        throw new AppError("Mã quận/huyện không hợp lệ.", 400);
    }

    const existing = await branchModel.findByCode(code);
    if (existing) {
        throw new AppError("Mã chi nhánh đã tồn tại.", 409);
    }

    return branchModel.create({
        code,
        name,
        address,
        phone: normalizeOptionalString(payload.phone) ?? null,
        provinceId,
        provinceName: normalizeOptionalString(payload.provinceName) || "TP. Hồ Chí Minh",
        districtId,
        districtName: normalizeOptionalString(payload.districtName) ?? null,
        wardCode: normalizeOptionalString(payload.wardCode) ?? null,
        wardName: normalizeOptionalString(payload.wardName) ?? null,
        ghnShopId: normalizeOptionalString(payload.ghnShopId) ?? null,
        isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true
    });
}

async function adminUpdateBranch(id, payload = {}) {
    const existing = await branchModel.findById(id, { includeDeleted: false });
    if (!existing) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }

    const fields = {};

    if (payload.code !== undefined) {
        const nextCode = normalizeRequiredString(payload.code, "Mã chi nhánh").toUpperCase();
        if (nextCode !== existing.code) {
            const duplicate = await branchModel.findByCode(nextCode);
            if (duplicate && duplicate.id !== existing.id) {
                throw new AppError("Mã chi nhánh đã tồn tại.", 409);
            }
        }
        fields.code = nextCode;
    }

    if (payload.name !== undefined) {
        fields.name = normalizeRequiredString(payload.name, "Tên chi nhánh");
    }

    if (payload.address !== undefined) {
        fields.address = normalizeRequiredString(payload.address, "Địa chỉ chi nhánh");
    }

    if (payload.phone !== undefined) {
        fields.phone = normalizeOptionalString(payload.phone);
    }

    if (payload.provinceId !== undefined) {
        const provinceId = Number(payload.provinceId);
        assertHcmProvince(provinceId);
        fields.provinceId = provinceId;
    }

    if (payload.provinceName !== undefined) {
        fields.provinceName = normalizeOptionalString(payload.provinceName) || "TP. Hồ Chí Minh";
    }

    if (payload.districtId !== undefined) {
        const districtId = Number(payload.districtId);
        if (!Number.isInteger(districtId) || districtId <= 0) {
            throw new AppError("Mã quận/huyện không hợp lệ.", 400);
        }
        fields.districtId = districtId;
    }

    if (payload.districtName !== undefined) {
        fields.districtName = normalizeOptionalString(payload.districtName);
    }

    if (payload.wardCode !== undefined) {
        fields.wardCode = normalizeOptionalString(payload.wardCode);
    }

    if (payload.wardName !== undefined) {
        fields.wardName = normalizeOptionalString(payload.wardName);
    }

    if (payload.ghnShopId !== undefined) {
        fields.ghnShopId = normalizeOptionalString(payload.ghnShopId);
    }

    if (payload.isActive !== undefined) {
        const nextActive = Boolean(payload.isActive);
        if (existing.is_default && !nextActive) {
            throw new AppError("Không thể ngừng hoạt động chi nhánh mặc định.", 400);
        }
        fields.isActive = nextActive;
    }

    return branchModel.update(id, fields);
}

async function adminDeleteBranch(id) {
    const existing = await branchModel.findById(id, { includeDeleted: false });
    if (!existing) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }
    if (existing.is_default) {
        throw new AppError("Không thể xóa chi nhánh mặc định.", 400);
    }
    return branchModel.softDelete(id);
}

module.exports = {
    getPublicBranches,
    getPublicBranchById,
    adminGetAllBranches,
    adminGetBranchById,
    adminCreateBranch,
    adminUpdateBranch,
    adminDeleteBranch
};
