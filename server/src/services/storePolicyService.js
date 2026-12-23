const storePolicyModel = require("../models/storePolicyModel");
const AppError = require("../utils/AppError");
const { SHIPPING_RULE } = require("../utils/pricing");

const POLICY_KEYS = Object.freeze({
    FREE_THRESHOLD: "free_shipping_threshold",
    PER_KM_FEE: "shipping_per_km_fee",
    MIN_FEE: "shipping_min_fee"
});

const ALL_POLICY_KEYS = Object.freeze(Object.values(POLICY_KEYS));

const MAX_FREE_THRESHOLD = 1000000000;
const MAX_PER_KM_FEE = 1000000;
const CACHE_TTL_MS = 30000;

let cachedShippingPolicy = null;
let cacheLoadedAt = 0;

function parsePolicyNonNegativeInt(rawValue, fallbackValue) {
    if (rawValue === undefined || rawValue === null || rawValue === "") {
        return fallbackValue;
    }
    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 0) {
        return fallbackValue;
    }
    return parsed;
}

function buildShippingPolicyObject(rows = []) {
    const byKey = new Map(rows.map((row) => [row.policy_key, row]));
    const thresholdRow = byKey.get(POLICY_KEYS.FREE_THRESHOLD);
    const perKmRow = byKey.get(POLICY_KEYS.PER_KM_FEE);
    const minFeeRow = byKey.get(POLICY_KEYS.MIN_FEE);

    const freeThreshold = parsePolicyNonNegativeInt(thresholdRow?.policy_value, SHIPPING_RULE.freeThreshold);
    const perKmFee = Number(perKmRow?.policy_value);
    if (!Number.isSafeInteger(perKmFee) || perKmFee <= 0 || perKmFee > MAX_PER_KM_FEE) {
        throw new AppError("Cấu hình đơn giá vận chuyển mỗi km chưa hợp lệ.", 503);
    }
    const minFee = parsePolicyNonNegativeInt(minFeeRow?.policy_value, SHIPPING_RULE.minFee);
    const policyUpdatedAt = [thresholdRow?.updatedAt, perKmRow?.updatedAt]
        .filter(Boolean)
        .sort((first, second) => new Date(second).getTime() - new Date(first).getTime())[0] || null;

    return {
        freeThreshold,
        perKmFee,
        minFee,
        updatedAt: policyUpdatedAt
    };
}

function invalidateShippingPolicyCache() {
    cachedShippingPolicy = null;
    cacheLoadedAt = 0;
}

async function getShippingPolicy({ bypassCache = false } = {}) {
    const now = Date.now();
    if (!bypassCache && cachedShippingPolicy && now - cacheLoadedAt < CACHE_TTL_MS) {
        return cachedShippingPolicy;
    }

    const rows = await storePolicyModel.findByKeys(ALL_POLICY_KEYS);
    cachedShippingPolicy = buildShippingPolicyObject(rows);
    cacheLoadedAt = now;
    return cachedShippingPolicy;
}

function validatePolicyInteger(value, label, maxLimit) {
    if (value === undefined || value === null || value === "") {
        throw new AppError(`${label} không được để trống.`, 400);
    }
    const num = Number(value);
    if (!Number.isFinite(num) || !Number.isInteger(num)) {
        throw new AppError(`${label} phải là số nguyên hợp lệ.`, 400);
    }
    if (num < 0) {
        throw new AppError(`${label} không được nhỏ hơn 0.`, 400);
    }
    if (num > maxLimit) {
        const formattedMax = maxLimit.toLocaleString("vi-VN");
        throw new AppError(`${label} không được vượt quá ${formattedMax}đ.`, 400);
    }
    return num;
}

async function updateShippingPolicy({ freeThreshold, perKmFee, expectedUpdatedAt = null } = {}, adminUserId = null) {
    if (freeThreshold === undefined && perKmFee === undefined) {
        throw new AppError("Vui lòng nhập ngưỡng miễn phí vận chuyển hoặc đơn giá vận chuyển mỗi km.", 400);
    }

    const entries = [];
    if (freeThreshold !== undefined) {
        const validFreeThreshold = validatePolicyInteger(freeThreshold, "Ngưỡng miễn phí vận chuyển", MAX_FREE_THRESHOLD);
        entries.push({
            policyKey: POLICY_KEYS.FREE_THRESHOLD,
            policyValue: String(validFreeThreshold),
            valueType: "INT",
            description: "Ngưỡng giá trị đơn hàng tối thiểu để miễn phí vận chuyển toàn shop (VNĐ)"
        });
    }
    if (perKmFee !== undefined) {
        const validPerKmFee = validatePolicyInteger(perKmFee, "Đơn giá vận chuyển mỗi km", MAX_PER_KM_FEE);
        if (validPerKmFee === 0) {
            throw new AppError("Đơn giá vận chuyển mỗi km phải lớn hơn 0.", 400);
        }
        entries.push({
            policyKey: POLICY_KEYS.PER_KM_FEE,
            policyValue: String(validPerKmFee),
            valueType: "INT",
            description: "Phí giao nội thành trên mỗi km quãng đường (VNĐ/km)"
        });
    }

    await storePolicyModel.upsertPolicies(
        entries,
        adminUserId,
        expectedUpdatedAt,
        [POLICY_KEYS.FREE_THRESHOLD, POLICY_KEYS.PER_KM_FEE]
    );

    invalidateShippingPolicyCache();
    return await getShippingPolicy({ bypassCache: true });
}

async function getAllPolicies() {
    return await storePolicyModel.findAll();
}

module.exports = {
    POLICY_KEYS,
    getShippingPolicy,
    updateShippingPolicy,
    getAllPolicies,
    invalidateShippingPolicyCache
};

