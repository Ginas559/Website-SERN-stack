const STATUS_LABELS = Object.freeze({
    ready_to_pick: "Chờ lấy hàng",
    picking: "Đang lấy hàng",
    picked: "Đã lấy hàng",
    storing: "Đang lưu kho",
    transporting: "Đang trung chuyển",
    sorting: "Đang phân loại",
    delivering: "Đang giao hàng",
    delivered: "Đã giao thành công",
    delivery_fail: "Giao hàng thất bại",
    waiting_to_return: "Chờ hoàn hàng",
    return: "Đang hoàn hàng",
    returned: "Đã hoàn hàng",
    cancel: "Đã hủy"
});

function firstValue(...values) {
    return values.find((value) => value !== undefined && value !== null && value !== "") ?? null;
}

function numericValue(value) {
    if (value === undefined || value === null || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function parseJson(value) {
    if (typeof value !== "string") return value || {};
    try {
        return JSON.parse(value);
    } catch {
        return {};
    }
}

function unwrap(value) {
    const parsed = parseJson(value);
    if (parsed?.data && !parsed.order_code && !parsed.orderCode) return parsed.data;
    return parsed;
}

function normalizeGhnTracking(detailValue, fallbackValue = {}, orderCode = null) {
    const detail = unwrap(detailValue);
    const fallback = unwrap(fallbackValue);
    const status = String(firstValue(detail.status, detail.Status, fallback.status, fallback.Status) || "")
        .trim()
        .toLowerCase();
    const rawItems = Array.isArray(detail.items)
        ? detail.items
        : (Array.isArray(fallback.items) ? fallback.items : []);

    return {
        orderCode: firstValue(detail.order_code, detail.orderCode, fallback.order_code, fallback.orderCode, orderCode),
        status,
        statusLabel: STATUS_LABELS[status] || status || "Chưa có trạng thái",
        expectedPickupTime: firstValue(
            detail.expected_pickup_time,
            detail.expected_pick_time,
            detail.expected_pickup_date,
            detail.expectedPickupTime,
            fallback.expected_pickup_time,
            fallback.expected_pick_time,
            fallback.expected_pickup_date,
            fallback.expectedPickupTime
        ),
        expectedDeliveryTime: firstValue(
            detail.expected_delivery_time,
            detail.leadtime,
            detail.expectedDeliveryTime,
            fallback.expected_delivery_time,
            fallback.leadtime,
            fallback.expectedDeliveryTime
        ),
        weightGrams: numericValue(firstValue(detail.weight, detail.total_weight, fallback.weight, fallback.total_weight)),
        lengthCm: numericValue(firstValue(detail.length, fallback.length)),
        widthCm: numericValue(firstValue(detail.width, fallback.width)),
        heightCm: numericValue(firstValue(detail.height, fallback.height)),
        codAmount: numericValue(firstValue(detail.cod_amount, detail.codAmount, fallback.cod_amount, fallback.codAmount)),
        shippingFee: numericValue(firstValue(detail.total_fee, detail.shipping_fee, detail.totalFee, fallback.total_fee, fallback.shipping_fee, fallback.totalFee)),
        updatedAt: firstValue(detail.updated_date, detail.updated_at, detail.updatedAt, fallback.updated_date, fallback.updated_at, fallback.updatedAt),
        items: rawItems.map((item) => ({
            name: String(firstValue(item?.name, item?.title, "Sản phẩm")),
            quantity: Math.max(1, numericValue(firstValue(item?.quantity, item?.qty)) || 1)
        }))
    };
}

module.exports = { normalizeGhnTracking, STATUS_LABELS };
