const SHIPPING_RULE = Object.freeze({
    freeThreshold: 250000,
    standardFee: 25000,
    perKmFee: 5000,
    minFee: 15000,
    maxFee: 40000
});

const FEE_ROUNDING_STEP = 1000;

const SUPPORTED_PAYMENT_METHODS = Object.freeze(["COD", "VNPAY"]);

function calculateDiscountedUnitPrice(price, discount = 0) {
    const rawPrice = Math.max(0, Number(price) || 0);
    const rate = Math.max(0, Math.min(100, Number(discount) || 0));
    if (rate <= 0) return rawPrice;
    return Math.round(rawPrice * (1 - rate / 100));
}

function isFlashSaleActive(book, now = new Date()) {
    const startsAt = book.flash_sale_starts_at ? new Date(book.flash_sale_starts_at) : null;
    const endsAt = book.flash_sale_ends_at ? new Date(book.flash_sale_ends_at) : null;
    const saleRate = Number(book.flash_sale_discount);
    return Number.isFinite(saleRate)
        && saleRate >= 1
        && saleRate <= 100
        && startsAt
        && endsAt
        && startsAt <= now
        && now < endsAt
        && !book.flash_sale_is_deleted;
}

function getEffectiveDiscount(book, now = new Date()) {
    if (isFlashSaleActive(book, now)) return Number(book.flash_sale_discount);
    return Math.max(0, Math.min(100, Number(book.discount) || 0));
}

function calculateEffectiveUnitPrice(book, now = new Date()) {
    return calculateDiscountedUnitPrice(book.price, getEffectiveDiscount(book, now));
}

function calculateEffectiveDiscount(book, now = new Date()) {
    return getEffectiveDiscount(book, now);
}

function applyEffectivePricing(book, now = new Date()) {
    const discount = getEffectiveDiscount(book, now);
    return {
        ...book,
        effectiveDiscount: discount,
        effectivePrice: calculateDiscountedUnitPrice(book.price, discount),
        flashSaleActive: isFlashSaleActive(book, now),
    };
}

function pickRuleAmount(rule, key) {
    const raw = rule?.[key];
    if (raw === undefined || raw === null || raw === "") {
        return SHIPPING_RULE[key];
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : SHIPPING_RULE[key];
}

function resolveDistanceFeeRule(rule = SHIPPING_RULE) {
    const perKmFee = pickRuleAmount(rule, "perKmFee");
    const minFee = pickRuleAmount(rule, "minFee");
    const maxFee = Math.max(minFee, pickRuleAmount(rule, "maxFee"));
    return { perKmFee, minFee, maxFee };
}

function calculateDistanceShippingFee(distanceKm, rule = SHIPPING_RULE) {
    const km = Math.max(0, Number(distanceKm) || 0);
    const { perKmFee, minFee, maxFee } = resolveDistanceFeeRule(rule);

    const roundedFee = Math.round((km * perKmFee) / FEE_ROUNDING_STEP) * FEE_ROUNDING_STEP;
    const fee = Math.min(maxFee, Math.max(minFee, roundedFee));

    return {
        distanceKm: km,
        perKmFee,
        minFee,
        maxFee,
        roundedFee,
        fee,
        appliedMinFee: roundedFee < minFee,
        appliedMaxFee: roundedFee > maxFee
    };
}

function calculateSelectedItemsTotals(items = [], now = new Date()) {
    let subtotal = 0;
    let totalQuantity = 0;
    const lineItems = [];

    for (const item of items) {
        const qty = Math.max(1, Number(item.quantity) || 1);
        const unitPrice = calculateEffectiveUnitPrice(item, now);
        const lineTotal = unitPrice * qty;

        subtotal += lineTotal;
        totalQuantity += qty;
        lineItems.push({
            bookId: item.book_id ?? item.bookId ?? item.id,
            quantity: qty,
            unitPrice,
            total: lineTotal
        });
    }

    return { subtotal, totalQuantity, lineItems };
}


function calculateShippingFee(subtotal, rule = SHIPPING_RULE) {
    const safeSubtotal = Math.max(0, Number(subtotal) || 0);
    if (safeSubtotal === 0 || safeSubtotal >= rule.freeThreshold) {
        return 0;
    }
    return rule.standardFee;
}

function getPromotionScope(discount) {
    const explicitScope = String(discount?.promotion_scope || discount?.promotionScope || "")
        .trim()
        .toUpperCase();
    if (explicitScope === "SHIPPING" || explicitScope === "ORDER") return explicitScope;

    const cleanCode = String(discount?.code || "").trim().toUpperCase();
    return cleanCode.startsWith("FREESHIP") ? "SHIPPING" : "ORDER";
}

function isShippingPromotion(discount) {
    return getPromotionScope(discount) === "SHIPPING";
}

function calculateOrderAmounts({ subtotal = 0, shippingFee = 0, productDiscount = 0, shippingDiscount = 0 } = {}) {
    const safeSubtotal = Math.max(0, Number(subtotal) || 0);
    const safeShippingFee = Math.max(0, Number(shippingFee) || 0);
    const safeProductDiscount = Math.min(safeSubtotal, Math.max(0, Number(productDiscount) || 0));
    const safeShippingDiscount = Math.min(safeShippingFee, Math.max(0, Number(shippingDiscount) || 0));
    const customerShippingFee = safeShippingFee - safeShippingDiscount;

    return {
        subtotal: safeSubtotal,
        shippingFee: safeShippingFee,
        productDiscount: safeProductDiscount,
        shippingDiscount: safeShippingDiscount,
        customerShippingFee,
        total: Math.max(0, safeSubtotal - safeProductDiscount + customerShippingFee),
        ghnCodAmount: Math.max(0, safeSubtotal - safeProductDiscount + customerShippingFee)
    };
}

module.exports = {
    SHIPPING_RULE,
    SUPPORTED_PAYMENT_METHODS,
    calculateDiscountedUnitPrice,
    calculateEffectiveUnitPrice,
    calculateEffectiveDiscount,
    getEffectiveDiscount,
    isFlashSaleActive,
    applyEffectivePricing,
    calculateShippingFee,
    calculateDistanceShippingFee,
    resolveDistanceFeeRule,
    calculateSelectedItemsTotals,
    getPromotionScope,
    isShippingPromotion,
    calculateOrderAmounts
};

