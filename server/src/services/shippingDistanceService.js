const crypto = require("crypto");
const AppError = require("../utils/AppError");
const shippingDistanceModel = require("../models/shippingDistanceModel");
const { isInsideHcmBounds, isValidCoordinate, parseCoordinatePair, roundKm } = require("../utils/geoDistance");

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving";
const USER_AGENT = "BookStore-HCMUTE/1.0 (shipping fee quote for course project)";
const REQUEST_TIMEOUT_MS = 6000;
const NOMINATIM_MIN_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CACHE_KEY_VERSION = "v2-administrative";

const DEBUG_SHIPPING_DISTANCE = process.env.DEBUG_SHIPPING_DISTANCE === "1";

function debugShippingEvent(event, details = {}) {
    if (!DEBUG_SHIPPING_DISTANCE) {
        return;
    }
    console.log(JSON.stringify({
        event,
        ...details
    }));
}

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

function normalizeAdministrativeName(value) {
    return normalizeText(value)
        .replace(/^(?:tp|thanh pho|thành phố)\s+/, "")
        .replace(/^(?:quan|quận|huyen|huyện|thi xa|thị xã)\s+/, "")
        .replace(/^(?:phuong|phường|xa|xã|thi tran|thị trấn)\s+/, "")
        .trim();
}

function exactAdministrativeMatch(expected, candidates = []) {
    const expectedCore = normalizeAdministrativeName(expected);
    if (!expectedCore) {
        return false;
    }
    return candidates
        .filter(Boolean)
        .some((candidate) => normalizeAdministrativeName(candidate) === expectedCore);
}

function validateProvince(addressFields, provinceName) {
    if (!provinceName) {
        return false;
    }
    const normalizedProvince = normalizeText(provinceName);
    const normalized = normalizeAdministrativeName(provinceName);
    const candidates = [
        addressFields.city,
        addressFields.state,
        addressFields.province,
        addressFields.region
    ].filter(Boolean);
    if (normalizedProvince.includes("ho chi minh") || normalized === "ho chi minh") {
        return candidates.some((candidate) => {
            const value = normalizeAdministrativeName(candidate);
            return value === "ho chi minh";
        });
    }
    return exactAdministrativeMatch(provinceName, candidates);
}

function validateAdministrativeResult(hit, areaNames, role = "destination") {
    const addressFields = hit?.address || {};
    const wardCandidates = [
        addressFields.suburb,
        addressFields.neighbourhood,
        addressFields.village,
        addressFields.quarter,
        addressFields.ward
    ];
    const districtCandidates = [
        addressFields.county,
        addressFields.city_district,
        addressFields.state_district,
        addressFields.district,
        addressFields.municipality
    ];
    const provinceMatched = validateProvince(addressFields, areaNames?.provinceName);
    const wardMatched = role === "origin" && !areaNames?.wardName
        ? true
        : exactAdministrativeMatch(areaNames?.wardName, wardCandidates);

    let districtMatched = exactAdministrativeMatch(areaNames?.districtName, districtCandidates);
    if (role === "origin") {
        districtMatched = districtCandidates.some(Boolean)
            ? exactAdministrativeMatch(areaNames?.districtName, districtCandidates)
            : null;
    }

    if (role === "origin") {
        return {
            provinceMatched,
            wardMatched,
            districtMatched,
            accepted: provinceMatched && wardMatched,
            reason: !provinceMatched
                ? "province_mismatch"
                : !wardMatched
                    ? "ward_mismatch"
                    : null
        };
    }

    const hasDistrictField = districtCandidates.some(Boolean);
    const districtAccepted = hasDistrictField ? districtMatched : true;

    return {
        provinceMatched,
        wardMatched,
        districtMatched,
        accepted: provinceMatched && wardMatched && districtAccepted,
        reason: !provinceMatched
            ? "province_mismatch"
            : !wardMatched
                ? "ward_mismatch"
                : !districtAccepted
                    ? "district_unknown_or_mismatch"
                    : null
    };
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

function buildFullBranchAddress(origin) {
    return buildAdministrativeGeocodingQuery(origin);
}

function buildAdministrativeGeocodingQuery(location = {}) {
    return [
        location.wardName,
        location.districtName,
        location.provinceName,
        "Việt Nam"
    ].filter(Boolean).join(", ");
}

function clearOriginPointCache(branchId = null) {
    if (branchId === null || branchId === undefined) {
        originPointCache.clear();
        return;
    }
    const prefix = `branch:${Number(branchId)}|`;
    for (const key of originPointCache.keys()) {
        if (key.startsWith(prefix)) {
            originPointCache.delete(key);
        }
    }
}

async function resolveOriginPoint(origin = null) {
    if (!origin || typeof origin !== "object" || origin.branchId === null || origin.branchId === undefined) {
        return null;
    }
    const pinnedOrigin = parseCoordinatePair(origin.lat, origin.lng);
    if (pinnedOrigin.provided && pinnedOrigin.valid && isInsideHcmBounds(pinnedOrigin.point)) {
        const resolved = Object.freeze({ lat: pinnedOrigin.point.lat, lng: pinnedOrigin.point.lng });
        debugShippingEvent("GEOCODE_ORIGIN", {
            branchId: origin.branchId,
            originPointCacheHit: false,
            validationResult: "pinned_origin"
        });
        return { point: resolved, isDefault: false, isPinned: true };
    }
    const cleanAddress = buildFullBranchAddress(origin);
    if (!cleanAddress) {
        return null;
    }
    const cacheKey = `branch:${Number(origin.branchId)}|${normalizeText(cleanAddress)}`;
    if (originPointCache.has(cacheKey)) {
        debugShippingEvent("GEOCODE_ORIGIN", {
            query: cleanAddress,
            originPointCacheHit: true,
            validationResult: "cache_hit"
        });
        return { point: originPointCache.get(cacheKey), isDefault: false };
    }
    const areaNames = {
        wardName: origin.wardName || null,
        districtName: origin.districtName || null,
        provinceName: origin.provinceName || null
    };
    const point = await geocodeAddress(cleanAddress, areaNames, "GEOCODE_ORIGIN");
    if (!point || point.confidence !== "administrative") {
        return null;
    }
    const resolved = Object.freeze({ lat: Number(point.lat), lng: Number(point.lng) });
    originPointCache.set(cacheKey, resolved);
    return { point: resolved, isDefault: false };
}

function sleep(ms) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function fetchJson(url, eventName) {
    try {
        const response = await fetch(url, {
            headers: { Accept: "application/json", "User-Agent": USER_AGENT },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        debugShippingEvent(eventName, {
            queryOrUrl: url,
            httpStatus: response.status
        });
        if (!response.ok) {
            return null;
        }
        return await response.json();
    } catch {
        debugShippingEvent(eventName, {
            queryOrUrl: url,
            httpStatus: null,
            requestError: "timeout_or_network_error"
        });
        return null;
    }
}

let nominatimQueue = Promise.resolve();
let lastNominatimCallAt = 0;

function throttledNominatim(url, roleEvent) {
    const task = nominatimQueue.then(async () => {
        const waitMs = lastNominatimCallAt + NOMINATIM_MIN_INTERVAL_MS - Date.now();
        if (waitMs > 0) {
            await sleep(waitMs);
        }
        lastNominatimCallAt = Date.now();
        return await fetchJson(url, roleEvent);
    });
    nominatimQueue = task.then(() => undefined, () => undefined);
    return task;
}

function buildGeocodeCandidates(queryAddress, { wardName, districtName, provinceName }) {
    const administrativeQuery = buildAdministrativeGeocodingQuery({
        wardName,
        districtName,
        provinceName
    });
    return administrativeQuery ? [administrativeQuery] : [];
}

async function geocodeAddress(queryAddress, areaNames, roleEvent = "GEOCODE_DESTINATION") {
    for (const candidate of buildGeocodeCandidates(queryAddress, areaNames)) {
        const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=3&countrycodes=vn&addressdetails=1&q=${encodeURIComponent(candidate)}`;
        debugShippingEvent(roleEvent, {
            query: candidate,
            url
        });
        const results = await throttledNominatim(url, roleEvent);
        if (!Array.isArray(results)) {
            debugShippingEvent(roleEvent, {
                query: candidate,
                resultCount: 0,
                validationResult: "rejected",
                rejectionReason: "invalid_json_response"
            });
            continue;
        }
        debugShippingEvent(roleEvent, {
            query: candidate,
            resultCount: results.length
        });
        for (const hit of results) {
            const point = { lat: Number(hit?.lat), lng: Number(hit?.lon) };
            if (!isInsideVietnam(point)) {
                continue;
            }

            const role = roleEvent === "GEOCODE_ORIGIN" ? "origin" : "destination";
            const validation = validateAdministrativeResult(hit, areaNames, role);
            const validationEvent = roleEvent === "GEOCODE_ORIGIN" ? "VALIDATE_ORIGIN" : "VALIDATE_DESTINATION";
            debugShippingEvent(validationEvent, {
                resultFields: {
                    lat: point.lat,
                    lng: point.lng,
                    suburb: hit?.address?.suburb || null,
                    county: hit?.address?.county || null,
                    cityDistrict: hit?.address?.city_district || null,
                    district: hit?.address?.district || null,
                    municipality: hit?.address?.municipality || null,
                    city: hit?.address?.city || null,
                    displayName: hit?.display_name || null
                },
                wardExpected: areaNames?.wardName || null,
                wardMatched: validation.wardMatched,
                districtExpected: areaNames?.districtName || null,
                districtMatched: validation.districtMatched,
                provinceMatched: validation.provinceMatched,
                validationResult: validation.accepted ? "accepted" : "rejected",
                rejectionReason: validation.reason
            });
            if (!validation.accepted) {
                continue;
            }
            return { ...point, approximate: true, confidence: "administrative" };
        }
    }
    return null;
}

async function fetchRoadRoute(destination, originPoint) {
    const url = `${OSRM_ROUTE_URL}/${originPoint.lng},${originPoint.lat};${destination.lng},${destination.lat}?overview=false`;
    debugShippingEvent("OSRM_ROUTE", {
        queryOrUrl: url,
        origin: originPoint,
        destination,
        status: "requesting"
    });
    const data = await fetchJson(url, "OSRM_ROUTE");
    const route = data?.routes?.[0];
    const meters = Number(route?.distance);
    if (!Number.isFinite(meters) || meters < 0) {
        return null;
    }
    return { distanceMeters: meters, durationSeconds: Number(route.duration) || 0 };
}

function emptyResult() {
    return { distanceKm: null, durationMin: null, source: null, isApproximate: false, customerLocation: null, originLocation: null };
}

function fromCacheRow(row) {
    if (!row || !row.is_approximate) {
        return null;
    }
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
        customerLocation: isValidCoordinate({ lat, lng }) ? { lat, lng } : null,
        originLocation: null
    };
}

async function resolveDeliveryDistance({
    address,
    provinceName = null,
    districtName = null,
    wardName = null,
    origin = null,
    customerLat = null,
    customerLng = null
} = {}) {
    if (!origin || typeof origin !== "object" || origin.branchId === null || origin.branchId === undefined) {
        return emptyResult();
    }

    const pinnedCustomer = parseCoordinatePair(customerLat, customerLng);
    if (pinnedCustomer.provided) {
        if (!pinnedCustomer.valid || !isInsideHcmBounds(pinnedCustomer.point)) {
            throw new AppError("Vị trí ghim giao hàng không hợp lệ hoặc nằm ngoài phạm vi TP. Hồ Chí Minh.", 400);
        }
        const pinPoint = { lat: pinnedCustomer.point.lat, lng: pinnedCustomer.point.lng };
        const originResolution = await resolveOriginPoint(origin);
        if (!originResolution) {
            return { ...emptyResult(), customerLocation: pinPoint };
        }
        const { point: originPoint } = originResolution;
        const route = await fetchRoadRoute(pinPoint, originPoint);
        if (!route) {
            debugShippingEvent("OSRM_ROUTE", {
                validationResult: "rejected",
                rejectionReason: "no_valid_route",
                origin: originPoint,
                destination: pinPoint
            });
            return { ...emptyResult(), customerLocation: pinPoint, originLocation: originPoint };
        }
        const distanceKm = roundKm(route.distanceMeters / 1000);
        const durationMin = Math.max(1, Math.round(route.durationSeconds / 60));
        if (distanceKm === null) {
            return { ...emptyResult(), customerLocation: pinPoint, originLocation: originPoint };
        }
        return {
            distanceKm,
            durationMin,
            source: "USER_PIN_OSRM",
            isApproximate: false,
            customerLocation: pinPoint,
            originLocation: originPoint
        };
    }

    const pinnedOrigin = parseCoordinatePair(origin.lat, origin.lng);
    const hasPinnedOrigin = pinnedOrigin.provided && pinnedOrigin.valid && isInsideHcmBounds(pinnedOrigin.point);

    const areaNames = { wardName, districtName, provinceName };
    const destinationAdministrativeAddress = buildAdministrativeGeocodingQuery({
        wardName,
        districtName,
        provinceName
    });
    if (!destinationAdministrativeAddress) {
        return emptyResult();
    }

    const originAddress = hasPinnedOrigin
        ? `pin:${pinnedOrigin.point.lat.toFixed(6)},${pinnedOrigin.point.lng.toFixed(6)}`
        : buildFullBranchAddress(origin);
    const originPrefix = `${CACHE_KEY_VERSION}|branch:${origin.branchId}|origin:${normalizeText(originAddress)}|destination:`;
    const addressKey = crypto.createHash("sha256").update(`${originPrefix}${normalizeText(destinationAdministrativeAddress)}`).digest("hex");

    try {
        const cached = await shippingDistanceModel.findByAddressKey(addressKey);
        debugShippingEvent("DISTANCE_CACHE", {
            cacheKeyHash: addressKey,
            cacheHit: Boolean(cached),
            cacheResult: cached
                ? {
                    distanceKm: cached.distance_km,
                    source: cached.source,
                    isApproximate: Boolean(cached.is_approximate),
                    originAddress: cached.origin_address || null
                }
                : null
        });
        if (cached && cached.updatedAt && Date.now() - new Date(cached.updatedAt).getTime() < CACHE_TTL_MS) {
            const cachedResult = fromCacheRow(cached);
            if (cachedResult) {
                return {
                    ...cachedResult,
                    originLocation: hasPinnedOrigin ? { lat: pinnedOrigin.point.lat, lng: pinnedOrigin.point.lng } : null
                };
            }
        }
    } catch {
        // Cache hỏng không được chặn việc báo giá phí ship.
    }

    let location = await geocodeAddress(destinationAdministrativeAddress, areaNames);
    if (!location) {
        debugShippingEvent("VALIDATE_DESTINATION", {
            validationResult: "rejected",
            rejectionReason: "no_valid_administrative_result",
            query: destinationAdministrativeAddress
        });
        return {
            ...emptyResult(),
            originLocation: hasPinnedOrigin ? { lat: pinnedOrigin.point.lat, lng: pinnedOrigin.point.lng } : null
        };
    }
    let isApproximate = true;

    const originResolution = await resolveOriginPoint(origin);
    if (!originResolution) {
        debugShippingEvent("VALIDATE_ORIGIN", {
            validationResult: "rejected",
            rejectionReason: "no_valid_administrative_result",
            query: originAddress
        });
        return { ...emptyResult(), customerLocation: { lat: location.lat, lng: location.lng } };
    }
    const { point: originPoint } = originResolution;
    const route = await fetchRoadRoute(location, originPoint);
    if (!route) {
        debugShippingEvent("OSRM_ROUTE", {
            validationResult: "rejected",
            rejectionReason: "no_valid_route"
        });
        return { ...emptyResult(), customerLocation: { lat: location.lat, lng: location.lng }, originLocation: originPoint };
    }
    debugShippingEvent("OSRM_ROUTE", {
        result: {
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds
        },
        validationResult: "route_found"
    });
    const distanceKm = roundKm(route.distanceMeters / 1000);
    const durationMin = Math.max(1, Math.round(route.durationSeconds / 60));
    const source = "OSRM";

    if (distanceKm === null) {
        return { ...emptyResult(), customerLocation: { lat: location.lat, lng: location.lng }, originLocation: originPoint };
    }

    const result = {
        distanceKm,
        durationMin,
        source,
        isApproximate,
        customerLocation: { lat: location.lat, lng: location.lng },
        originLocation: originPoint
    };

    try {
        await shippingDistanceModel.saveDistance({
            addressKey,
            address: destinationAdministrativeAddress,
            branchId: origin.branchId,
            originAddress,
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
    HCM_AREA_POINTS,
    findAreaPoint,
    normalizeAdministrativeName,
    validateAdministrativeResult,
    buildAdministrativeGeocodingQuery,
    clearOriginPointCache,
    resolveOriginPoint,
    resolveDeliveryDistance
};