const crypto = require("crypto");
const shippingDistanceModel = require("../models/shippingDistanceModel");
const { estimateRoadKm, isValidCoordinate, roundKm } = require("../utils/geoDistance");

const SHOP_ORIGIN = Object.freeze({ lat: 10.8496, lng: 106.7721 });

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving";
const USER_AGENT = "BookStore-HCMUTE/1.0 (shipping fee quote for course project)";
const REQUEST_TIMEOUT_MS = 6000;
const NOMINATIM_MIN_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const HCM_AREA_POINTS = Object.freeze([
    { label: "Phường Long Trường, TP. Thủ Đức", pattern: /\blong truong\b/, lat: 10.8028, lng: 106.8298 },
    { label: "Phường Tăng Nhơn Phú, TP. Thủ Đức", pattern: /\btang nhon phu\b/, lat: 10.8418, lng: 106.7896 },
    { label: "Phường Phước Long B, TP. Thủ Đức", pattern: /\bphuoc long b\b/, lat: 10.8171, lng: 106.7795 },
    { label: "Quận 1", pattern: /\b(?:quan|q)\s*1\b/, lat: 10.7769, lng: 106.7009 },
    { label: "Quận 3", pattern: /\b(?:quan|q)\s*3\b/, lat: 10.7843, lng: 106.6844 },
    { label: "Quận 4", pattern: /\b(?:quan|q)\s*4\b/, lat: 10.7578, lng: 106.7013 },
    { label: "Quận 5", pattern: /\b(?:quan|q)\s*5\b/, lat: 10.754, lng: 106.6634 },
    { label: "Quận 6", pattern: /\b(?:quan|q)\s*6\b/, lat: 10.7481, lng: 106.6352 },
    { label: "Quận 7", pattern: /\b(?:quan|q)\s*7\b/, lat: 10.7327, lng: 106.7217 },
    { label: "Quận 8", pattern: /\b(?:quan|q)\s*8\b/, lat: 10.7241, lng: 106.6286 },
    { label: "Quận 10", pattern: /\b(?:quan|q)\s*10\b/, lat: 10.7746, lng: 106.6669 },
    { label: "Quận 11", pattern: /\b(?:quan|q)\s*11\b/, lat: 10.7638, lng: 106.6434 },
    { label: "Quận 12", pattern: /\b(?:quan|q)\s*12\b/, lat: 10.8672, lng: 106.6539 },
    { label: "Quận Bình Thạnh", pattern: /\bbinh thanh\b/, lat: 10.8106, lng: 106.7092 },
    { label: "Quận Tân Bình", pattern: /\btan binh\b/, lat: 10.8015, lng: 106.6526 },
    { label: "Quận Tân Phú", pattern: /\btan phu\b/, lat: 10.7907, lng: 106.6282 },
    { label: "Quận Phú Nhuận", pattern: /\bphu nhuan\b/, lat: 10.7948, lng: 106.6763 },
    { label: "Quận Gò Vấp", pattern: /\bgo vap\b/, lat: 10.8386, lng: 106.6653 },
    { label: "Quận Bình Tân", pattern: /\bbinh tan\b/, lat: 10.7655, lng: 106.6039 },
    { label: "Huyện Bình Chánh", pattern: /\bbinh chanh\b/, lat: 10.6873, lng: 106.5917 },
    { label: "Huyện Hóc Môn", pattern: /\bhoc mon\b/, lat: 10.8892, lng: 106.5953 },
    { label: "Huyện Củ Chi", pattern: /\bcu chi\b/, lat: 11.0067, lng: 106.4932 },
    { label: "Huyện Nhà Bè", pattern: /\bnha be\b/, lat: 10.6953, lng: 106.7049 },
    { label: "Huyện Cần Giờ", pattern: /\bcan gio\b/, lat: 10.4111, lng: 106.9547 },
    { label: "TP. Thủ Đức", pattern: /\bthu duc\b/, lat: 10.8698, lng: 106.7527 }
]);

function normalizeText(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/[.,;/\-()]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function findAreaPoint(text) {
    const haystack = normalizeText(text);
    if (!haystack) {
        return null;
    }
    return HCM_AREA_POINTS.find((area) => area.pattern.test(haystack)) || null;
}

function isInsideVietnam(point) {
    return isValidCoordinate(point)
        && point.lat >= 8 && point.lat <= 24
        && point.lng >= 102 && point.lng <= 115;
}

// KAN-204: cache toa do diem xuat phat (chi nhánh) theo dia chi da chuan hoa
// de khong goi Nominatim lap lai cho cung mot chi nhanh.
const originPointCache = new Map();

function isDefaultOriginAddress(address) {
    const normalized = normalizeText(address);
    if (!normalized) {
        return true;
    }
    return normalized.includes("vo van ngan") && normalized.includes("thu duc");
}

async function resolveOriginPoint(origin = null) {
    if (!origin || typeof origin !== "object") {
        return { point: SHOP_ORIGIN, isDefault: true };
    }
    const cleanAddress = String(origin.address || "").replace(/[\r\n\t]+/g, " ").trim();
    if (isDefaultOriginAddress(cleanAddress)) {
        return { point: SHOP_ORIGIN, isDefault: true };
    }
    const cacheKey = normalizeText(cleanAddress);
    if (originPointCache.has(cacheKey)) {
        return { point: originPointCache.get(cacheKey), isDefault: false };
    }
    const areaNames = {
        wardName: origin.wardName || null,
        districtName: origin.districtName || null,
        provinceName: origin.provinceName || null
    };
    let point = await geocodeAddress(cleanAddress, areaNames);
    if (!point) {
        const areaHint = [areaNames.wardName, areaNames.districtName, areaNames.provinceName].filter(Boolean).join(", ");
        const area = findAreaPoint(`${cleanAddress} ${areaHint}`);
        point = area ? { lat: area.lat, lng: area.lng } : SHOP_ORIGIN;
    }
    const resolved = Object.freeze({ lat: Number(point.lat), lng: Number(point.lng) });
    originPointCache.set(cacheKey, resolved);
    return { point: resolved, isDefault: false };
}

function sleep(ms) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function fetchJson(url) {
    try {
        const response = await fetch(url, {
            headers: { Accept: "application/json", "User-Agent": USER_AGENT },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        if (!response.ok) {
            return null;
        }
        return await response.json();
    } catch {
        return null;
    }
}

let nominatimQueue = Promise.resolve();
let lastNominatimCallAt = 0;

function throttledNominatim(url) {
    const task = nominatimQueue.then(async () => {
        const waitMs = lastNominatimCallAt + NOMINATIM_MIN_INTERVAL_MS - Date.now();
        if (waitMs > 0) {
            await sleep(waitMs);
        }
        lastNominatimCallAt = Date.now();
        return await fetchJson(url);
    });
    nominatimQueue = task.then(() => undefined, () => undefined);
    return task;
}

function buildGeocodeCandidates(queryAddress, { wardName, districtName, provinceName }) {
    const areaQuery = [wardName, districtName, provinceName].filter(Boolean).join(", ");
    return [...new Set([queryAddress, areaQuery].filter(Boolean))].slice(0, 2);
}

async function geocodeAddress(queryAddress, areaNames) {
    for (const candidate of buildGeocodeCandidates(queryAddress, areaNames)) {
        const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=1&countrycodes=vn&addressdetails=1&q=${encodeURIComponent(candidate)}`;
        const results = await throttledNominatim(url);
        const hit = Array.isArray(results) ? results[0] : null;
        if (!hit) {
            continue;
        }
        const point = { lat: Number(hit.lat), lng: Number(hit.lon) };
        if (isInsideVietnam(point)) {
            return { ...point, approximate: candidate !== queryAddress };
        }
    }
    return null;
}

async function fetchRoadRoute(destination, originPoint = SHOP_ORIGIN) {
    const url = `${OSRM_ROUTE_URL}/${originPoint.lng},${originPoint.lat};${destination.lng},${destination.lat}?overview=false`;
    const data = await fetchJson(url);
    const route = data?.routes?.[0];
    const meters = Number(route?.distance);
    if (!Number.isFinite(meters) || meters < 0) {
        return null;
    }
    return { distanceMeters: meters, durationSeconds: Number(route.duration) || 0 };
}

function emptyResult() {
    return { distanceKm: null, durationMin: null, source: null, isApproximate: false, customerLocation: null };
}

function fromCacheRow(row) {
    const distanceKm = roundKm(row.distance_km);
    if (distanceKm === null) {
        return null;
    }
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    return {
        distanceKm,
        durationMin: row.duration_min === null || row.duration_min === undefined ? null : Number(row.duration_min),
        source: row.source || "ESTIMATED",
        isApproximate: Boolean(row.is_approximate),
        customerLocation: isValidCoordinate({ lat, lng }) ? { lat, lng } : null
    };
}

async function resolveDeliveryDistance({ address, provinceName = null, districtName = null, wardName = null, origin = null } = {}) {
    const cleanAddress = String(address || "").replace(/[\r\n\t]+/g, " ").trim();
    const areaNames = { wardName, districtName, provinceName };
    const areaHint = [wardName, districtName, provinceName].filter(Boolean).join(", ");
    const queryAddress = cleanAddress || areaHint;
    if (!queryAddress) {
        return emptyResult();
    }

    // KAN-204: chi khop branchId vao key khi diem xuat phat khac mac dinh
    // => khong co origin/branchId thi addressKey giu nguyen nhu cu (tuong thich cache & test cu)
    const hasCustomOrigin = Boolean(origin && origin.branchId !== null && origin.branchId !== undefined)
        && !isDefaultOriginAddress(origin.address);
    const originPrefix = hasCustomOrigin ? `branch:${origin.branchId}|` : "";
    const addressKey = crypto.createHash("sha256").update(`${originPrefix}${normalizeText(queryAddress)}`).digest("hex");

    try {
        const cached = await shippingDistanceModel.findByAddressKey(addressKey);
        if (cached && cached.updatedAt && Date.now() - new Date(cached.updatedAt).getTime() < CACHE_TTL_MS) {
            const cachedResult = fromCacheRow(cached);
            if (cachedResult) {
                return cachedResult;
            }
        }
    } catch {
        // Cache hỏng không được chặn việc báo giá phí ship.
    }

    let location = await geocodeAddress(queryAddress, areaNames);
    let isApproximate = Boolean(location?.approximate);

    if (!location) {
        const area = findAreaPoint(`${cleanAddress} ${areaHint}`);
        if (!area) {
            return emptyResult();
        }
        location = { lat: area.lat, lng: area.lng };
        isApproximate = true;
    }

    const { point: originPoint } = await resolveOriginPoint(origin);
    const route = await fetchRoadRoute(location, originPoint);
    let distanceKm;
    let durationMin = null;
    let source;
    if (route) {
        distanceKm = roundKm(route.distanceMeters / 1000);
        durationMin = Math.max(1, Math.round(route.durationSeconds / 60));
        source = "OSRM";
    } else {
        distanceKm = roundKm(estimateRoadKm(originPoint, location));
        source = "ESTIMATED";
        isApproximate = true;
    }

    if (distanceKm === null) {
        return emptyResult();
    }

    const result = { distanceKm, durationMin, source, isApproximate, customerLocation: { lat: location.lat, lng: location.lng } };

    try {
        await shippingDistanceModel.saveDistance({
            addressKey,
            address: queryAddress,
            lat: location.lat,
            lng: location.lng,
            distanceKm,
            durationMin,
            source,
            isApproximate
        });
    } catch {
        // Ghi cache thất bại vẫn trả kết quả bình thường.
    }

    return result;
}

module.exports = {
    SHOP_ORIGIN,
    HCM_AREA_POINTS,
    findAreaPoint,
    isDefaultOriginAddress,
    resolveOriginPoint,
    resolveDeliveryDistance
};