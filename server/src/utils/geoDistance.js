const EARTH_RADIUS_KM = 6371.0088;
const ROAD_DISTANCE_FACTOR = 1.3;

function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}

function isValidCoordinate(point) {
    const lat = Number(point?.lat);
    const lng = Number(point?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng)
        && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function haversineKm(from, to) {
    if (!isValidCoordinate(from) || !isValidCoordinate(to)) {
        return null;
    }
    const dLat = toRadians(Number(to.lat) - Number(from.lat));
    const dLng = toRadians(Number(to.lng) - Number(from.lng));
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRadians(Number(from.lat))) * Math.cos(toRadians(Number(to.lat))) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function estimateRoadKm(from, to) {
    const straight = haversineKm(from, to);
    return straight === null ? null : straight * ROAD_DISTANCE_FACTOR;
}

function roundKm(value) {
    const km = Number(value);
    if (!Number.isFinite(km) || km < 0) {
        return null;
    }
    return Math.round(km * 10) / 10;
}

const HCM_BOUNDS = Object.freeze({
    minLat: 10.35,
    maxLat: 11.20,
    minLng: 106.33,
    maxLng: 107.05
});

function isInsideHcmBounds(point) {
    if (!isValidCoordinate(point)) {
        return false;
    }
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    return lat >= HCM_BOUNDS.minLat && lat <= HCM_BOUNDS.maxLat
        && lng >= HCM_BOUNDS.minLng && lng <= HCM_BOUNDS.maxLng;
}

function parseCoordinatePair(latValue, lngValue) {
    const hasLat = latValue !== undefined && latValue !== null && latValue !== "";
    const hasLng = lngValue !== undefined && lngValue !== null && lngValue !== "";
    if (!hasLat && !hasLng) {
        return { provided: false, point: null, valid: true };
    }
    if (!hasLat || !hasLng) {
        return { provided: true, point: null, valid: false };
    }
    const lat = Number(latValue);
    const lng = Number(lngValue);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isValidCoordinate({ lat, lng })) {
        return { provided: true, point: null, valid: false };
    }
    return { provided: true, point: { lat, lng }, valid: true };
}

module.exports = {
    EARTH_RADIUS_KM,
    ROAD_DISTANCE_FACTOR,
    HCM_BOUNDS,
    isValidCoordinate,
    isInsideHcmBounds,
    parseCoordinatePair,
    haversineKm,
    estimateRoadKm,
    roundKm
};