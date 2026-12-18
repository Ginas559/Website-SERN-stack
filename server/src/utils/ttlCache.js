function createTtlCache({ ttlMs = 60_000, now = () => Date.now() } = {}) {
    const store = new Map();
    return {
        get(key) {
            const hit = store.get(key);
            if (!hit) return undefined;
            if (now() >= hit.expiresAt) {
                store.delete(key);
                return undefined;
            }
            return hit.value;
        },
        set(key, value) {
            store.set(key, { value, expiresAt: now() + ttlMs });
            return value;
        },
        invalidateAll() {
            store.clear();
        },
        size() {
            return store.size;
        }
    };
}

module.exports = { createTtlCache };
