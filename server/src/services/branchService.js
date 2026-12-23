const branchModel = require("../models/branchModel");
const branchInventoryModel = require("../models/branchInventoryModel");
const userModel = require("../models/userModel");
const orderAssignmentModel = require("../models/orderAssignmentModel");
const orderModel = require("../models/orderModel");
const chatEventPublisher = require("../realtime/chatEventPublisher");
const auditLogService = require("./auditLogService");
const ghnService = require("./ghnService");
const AppError = require("../utils/AppError");
const { sql, connectDB } = require("../config/connectDB");
const { HCM_PROVINCE_ID } = require("../utils/shippingZone");
const shippingDistanceModel = require("../models/shippingDistanceModel");
const { clearOriginPointCache } = require("./shippingDistanceService");
const { isInsideHcmBounds, parseCoordinatePair } = require("../utils/geoDistance");

const BRANCH_CODE_REGEX = /^[A-Z0-9_-]{2,20}$/;
const PHONE_REGEX = /^0[35789]\d{8}$/;

function branchAuditSnapshot(branch) {
    if (!branch) return null;
    return {
        id: branch.id,
        code: branch.code,
        name: branch.name,
        districtId: branch.district_id ?? branch.districtId ?? null,
        wardCode: branch.ward_code ?? branch.wardCode ?? null,
        lat: branch.lat ?? null,
        lng: branch.lng ?? null,
        isActive: branch.is_active ?? branch.isActive ?? null,
        isDefault: branch.is_default ?? branch.isDefault ?? null,
        isDelete: branch.isDelete ?? null,
    };
}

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

function normalizeBranchCode(value) {
    const code = normalizeRequiredString(value, "Mã chi nhánh").toUpperCase();
    if (!BRANCH_CODE_REGEX.test(code)) {
        throw new AppError("Mã chi nhánh chỉ được gồm chữ cái, số, dấu gạch ngang hoặc gạch dưới (2-20 ký tự).", 400);
    }
    return code;
}

function normalizeOptionalPhone(value) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = String(value).trim().replace(/\D/g, "");
    if (!trimmed) return null;
    const normalized = trimmed.startsWith("84") && trimmed.length === 11
        ? `0${trimmed.slice(2)}`
        : trimmed;
    if (!PHONE_REGEX.test(normalized)) {
        throw new AppError("Số điện thoại chi nhánh không hợp lệ (yêu cầu 10 chữ số di động Việt Nam, bắt đầu bằng 03, 05, 07, 08 hoặc 09).", 400);
    }
    return normalized;
}

function normalizeOptionalHcmCoordinates(latValue, lngValue) {
    const parsed = parseCoordinatePair(latValue, lngValue);
    if (!parsed.provided) {
        return { provided: false, lat: null, lng: null };
    }
    if (!parsed.valid || !isInsideHcmBounds(parsed.point)) {
        throw new AppError("Tọa độ ghim chi nhánh không hợp lệ hoặc nằm ngoài phạm vi TP. Hồ Chí Minh.", 400);
    }
    return { provided: true, lat: parsed.point.lat, lng: parsed.point.lng };
}

function assertHcmProvince(provinceId) {
    if (Number(provinceId) !== HCM_PROVINCE_ID) {
        throw new AppError("Hiện tại hệ thống chỉ hỗ trợ chi nhánh trong TP. Hồ Chí Minh.", 400);
    }
}

async function resolveHcmLocation({ districtId, wardCode = null }) {
    if (!ghnService.GHN_CONFIG.token) {
        return { districtName: undefined, wardName: undefined };
    }

    const districts = await ghnService.getDistricts(HCM_PROVINCE_ID);
    const matchedDistrict = districts.find((district) => Number(district.districtId) === Number(districtId));
    if (!matchedDistrict) {
        throw new AppError("Quận/Huyện không thuộc TP. Hồ Chí Minh.", 400);
    }

    let wardName = null;
    if (wardCode) {
        const wards = await ghnService.getWards(districtId);
        const matchedWard = wards.find((ward) => String(ward.wardCode) === String(wardCode));
        if (!matchedWard) {
            throw new AppError("Phường/Xã không thuộc Quận/Huyện đã chọn.", 400);
        }
        wardName = matchedWard.wardName;
    }

    return {
        districtName: matchedDistrict.districtName,
        wardName
    };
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
    const [branches, roster] = await Promise.all([
        branchModel.findAll({ activeOnly: false }),
        branchModel.findStaffRoster()
    ]);
    const rosterById = new Map(roster.map((row) => [Number(row.branchId), row]));

    return branches.map((branch) => {
        const row = rosterById.get(Number(branch.id)) || {};
        return {
            ...branch,
            staff: {
                verifiedManagers: Number(row.verifiedManagers) || 0,
                pendingManagers: Number(row.pendingManagers) || 0,
                employees: Number(row.employees) || 0,
                shippers: Number(row.shippers) || 0,
                managerName: row.managerName ? String(row.managerName) : null
            }
        };
    });
}

async function adminGetBranchById(id) {
    const branch = await branchModel.findById(id, { includeDeleted: false });
    if (!branch) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }
    return branch;
}

async function adminCreateBranch(payload = {}, auditRequest = null) {
    const code = normalizeBranchCode(payload.code);
    const name = normalizeRequiredString(payload.name, "Tên chi nhánh");
    const phone = normalizeOptionalPhone(payload.phone);
    const provinceId = payload.provinceId !== undefined && payload.provinceId !== null
        ? Number(payload.provinceId)
        : HCM_PROVINCE_ID;
    assertHcmProvince(provinceId);

    const districtId = Number(payload.districtId);
    if (!Number.isInteger(districtId) || districtId <= 0) {
        throw new AppError("Mã quận/huyện không hợp lệ.", 400);
    }

    const wardCode = normalizeOptionalString(payload.wardCode) ?? null;
    const resolvedLocation = await resolveHcmLocation({ districtId, wardCode });
    const provinceName = normalizeOptionalString(payload.provinceName) || "TP. Hồ Chí Minh";
    const districtName = resolvedLocation.districtName ?? normalizeOptionalString(payload.districtName) ?? null;
    const wardName = wardCode
        ? (resolvedLocation.wardName ?? normalizeOptionalString(payload.wardName) ?? null)
        : null;
    const address = normalizeRequiredString(payload.address, "Địa chỉ chi nhánh");
    const coords = normalizeOptionalHcmCoordinates(payload.lat, payload.lng);

    const existing = await branchModel.findByCode(code);
    if (existing) {
        throw new AppError("Mã chi nhánh đã tồn tại.", 409);
    }

    const created = await branchModel.create({
        code,
        name,
        address,
        phone: phone ?? null,
        provinceId,
        provinceName,
        districtId,
        districtName,
        wardCode,
        wardName,
        ghnShopId: normalizeOptionalString(payload.ghnShopId) ?? null,
        lat: coords.lat,
        lng: coords.lng,
        isActive: false
    });

    if (auditRequest && created) {
        await auditLogService.recordBestEffort(auditRequest, {
            action: "CREATE_BRANCH",
            entityType: "BRANCH",
            entityId: created.id,
            afterData: branchAuditSnapshot(created)
        });
    }

    return created;
}

async function adminUpdateBranch(id, payload = {}, auditRequest = null) {
    const deactivating = payload.isActive !== undefined && !payload.isActive;
    if (!deactivating) {
        return adminUpdateBranchLocked(id, payload, auditRequest);
    }

    return chatEventPublisher.withBranchAccessLock(id, async () => {
        const existing = await branchModel.findById(id, { includeDeleted: false });
        if (!existing || Number(existing.is_active) !== 1) {
            return adminUpdateBranchLocked(id, payload, auditRequest);
        }

        const employeeIds = await userModel.findEmployeeIdsByBranch(id);
        return chatEventPublisher.withUserAccessLocks(employeeIds, async () => {
            const updated = await adminUpdateBranchLocked(id, payload, auditRequest);
            chatEventPublisher.revokeUserSockets(employeeIds);
            const latestEmployeeIds = await userModel.findEmployeeIdsByBranch(id);
            const newlyAffectedIds = latestEmployeeIds.filter((userId) => !employeeIds.includes(userId));
            await chatEventPublisher.withUserAccessLocks(newlyAffectedIds, async () => {
                chatEventPublisher.revokeUserSockets(newlyAffectedIds);
            });
            return updated;
        });
    });
}

async function adminUpdateBranchLocked(id, payload = {}, auditRequest = null) {
    const existing = await branchModel.findById(id, { includeDeleted: false });
    if (!existing) {
        throw new AppError("Không tìm thấy chi nhánh.", 404);
    }

    const fields = {};

    if (payload.code !== undefined) {
        const nextCode = normalizeBranchCode(payload.code);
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

    if (payload.phone !== undefined) {
        fields.phone = normalizeOptionalPhone(payload.phone);
    }

    if (payload.provinceId !== undefined) {
        const provinceId = Number(payload.provinceId);
        assertHcmProvince(provinceId);
        fields.provinceId = provinceId;
    }

    if (payload.provinceName !== undefined) {
        fields.provinceName = normalizeOptionalString(payload.provinceName) || "TP. Hồ Chí Minh";
    }

    const nextDistrictId = payload.districtId !== undefined ? Number(payload.districtId) : existing.district_id;
    if (payload.districtId !== undefined) {
        if (!Number.isInteger(nextDistrictId) || nextDistrictId <= 0) {
            throw new AppError("Mã quận/huyện không hợp lệ.", 400);
        }
        fields.districtId = nextDistrictId;
    }

    const nextWardCode = payload.wardCode !== undefined
        ? normalizeOptionalString(payload.wardCode)
        : existing.ward_code;
    if (payload.wardCode !== undefined) {
        fields.wardCode = nextWardCode;
    }

    if (payload.districtId !== undefined || payload.wardCode !== undefined) {
        const resolvedLocation = await resolveHcmLocation({
            districtId: nextDistrictId,
            wardCode: nextWardCode
        });
        if (resolvedLocation.districtName !== undefined) {
            fields.districtName = resolvedLocation.districtName;
        } else if (payload.districtName !== undefined) {
            fields.districtName = normalizeOptionalString(payload.districtName);
        }
        if (nextWardCode === null) {
            fields.wardName = null;
        } else if (resolvedLocation.wardName !== undefined) {
            fields.wardName = resolvedLocation.wardName;
        } else if (payload.wardName !== undefined) {
            fields.wardName = normalizeOptionalString(payload.wardName);
        }
    } else {
        if (payload.districtName !== undefined) {
            fields.districtName = normalizeOptionalString(payload.districtName);
        }
        if (payload.wardName !== undefined) {
            fields.wardName = normalizeOptionalString(payload.wardName);
        }
    }

    if (payload.address !== undefined) {
        fields.address = normalizeRequiredString(payload.address, "Địa chỉ chi nhánh");
    }

    if (payload.ghnShopId !== undefined) {
        fields.ghnShopId = normalizeOptionalString(payload.ghnShopId);
    }

    if (payload.lat !== undefined || payload.lng !== undefined) {
        const coords = normalizeOptionalHcmCoordinates(payload.lat, payload.lng);
        fields.lat = coords.lat;
        fields.lng = coords.lng;
    }

    if (payload.isActive !== undefined) {
        const nextActive = Boolean(payload.isActive);
        if (existing.is_default && !nextActive) {
            throw new AppError("Không thể ngừng hoạt động chi nhánh mặc định.", 400);
        }
        fields.isActive = nextActive;
    }

    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        if (fields.isActive !== undefined) {
            await branchInventoryModel.lockAllBooksForStockUpdate(transaction);
        }
        const lockedBranch = await branchModel.findByIdForUpdate(id, transaction);
        if (!lockedBranch) {
            throw new AppError("Không tìm thấy chi nhánh.", 404);
        }
        if (lockedBranch.is_default && fields.isActive === false) {
            throw new AppError("Không thể ngừng hoạt động chi nhánh mặc định.", 400);
        }
        if (fields.isActive === true && !lockedBranch.is_active) {
            const verifiedManagers = await branchModel.countVerifiedManagers(id, transaction);
            if (verifiedManagers !== 1) {
                throw new AppError("Chỉ có thể kích hoạt chi nhánh khi có đúng một Manager đã xác minh OTP và đang hoạt động.", 409, undefined, {
                    code: "BRANCH_MANAGER_REQUIRED"
                });
            }
        }

        const updated = await branchModel.update(id, fields, transaction);
        if (!updated) {
            throw new AppError("Chi nhánh đã thay đổi, vui lòng tải lại.", 409);
        }
        if (fields.isActive !== undefined && Boolean(fields.isActive) !== Boolean(lockedBranch.is_active)) {
            await branchInventoryModel.syncBooksTotalQuantityForBranch(id, transaction);
        }
        if (auditRequest) {
            const activeChanged = fields.isActive !== undefined
                && Boolean(fields.isActive) !== Boolean(lockedBranch.is_active);
            await auditLogService.record(auditRequest, {
                action: activeChanged
                    ? (fields.isActive ? "ACTIVATE_BRANCH" : "DEACTIVATE_BRANCH")
                    : "UPDATE_BRANCH",
                entityType: "BRANCH",
                entityId: id,
                beforeData: branchAuditSnapshot(lockedBranch),
                afterData: branchAuditSnapshot(updated)
            }, transaction);
        }
        await transaction.commit();
        if (
            fields.address !== undefined
            || fields.provinceId !== undefined
            || fields.provinceName !== undefined
            || fields.districtId !== undefined
            || fields.districtName !== undefined
            || fields.wardCode !== undefined
            || fields.wardName !== undefined
            || fields.lat !== undefined
            || fields.lng !== undefined
        ) {
            clearOriginPointCache(id);
            try {
                await shippingDistanceModel.invalidateByBranchId(id);
            } catch {
                // Cache metadata is unavailable until migration 047 is applied.
            }
        }
        return updated;
    } catch (error) {
        try { await transaction.rollback(); } catch { void error; }
        throw error;
    }
}

async function adminDeleteBranch(id, auditRequest = null) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const branch = await branchModel.findByIdForUpdate(id, transaction);
        if (!branch) {
            throw new AppError("Không tìm thấy chi nhánh.", 404);
        }
        if (Number(branch.is_default) === 1) {
            throw new AppError("Không thể xóa chi nhánh mặc định.", 400);
        }

        const staffReference = await branchModel.findInternalStaffForUpdate(id, transaction);
        if (staffReference) {
            throw new AppError("Không thể xóa chi nhánh vẫn đang được gán cho nhân viên nội bộ.", 409);
        }

        const unfinishedAssignment = await orderAssignmentModel.findUnfinishedByBranchId(id, transaction);
        if (unfinishedAssignment) {
            throw new AppError("Không thể xóa chi nhánh còn đơn hàng đang được shipper xử lý.", 409);
        }

        const nonterminalOrder = await orderModel.findNonterminalByBranchId(id, transaction);
        if (nonterminalOrder) {
            throw new AppError("Không thể xóa chi nhánh còn đơn hàng chưa hoàn tất.", 409);
        }

        const totalStock = await branchModel.getTotalStockByBranch(id, transaction);
        if (totalStock > 0) {
            throw new AppError("Không thể xóa chi nhánh vẫn còn sách tồn kho.", 400);
        }

        const deleted = await branchModel.softDelete(id, transaction);
        if (!deleted) {
            throw new AppError("Chi nhánh đã thay đổi, vui lòng tải lại.", 409);
        }

        if (auditRequest) {
            await auditLogService.record(auditRequest, {
                action: "ARCHIVE_BRANCH",
                entityType: "BRANCH",
                entityId: id,
                beforeData: branchAuditSnapshot(branch),
                afterData: branchAuditSnapshot(deleted)
            }, transaction);
        }

        await transaction.commit();
        return deleted;
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void error;
        }
        throw error;
    }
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
