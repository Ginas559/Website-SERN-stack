const { createTtlCache } = require("./ttlCache");

const statsCache = createTtlCache({ ttlMs: 60_000 });

module.exports = { statsCache };
