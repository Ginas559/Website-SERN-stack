"use strict";

// CLI entrypoints print error.name only, which hides the real reason behind
// AggregateError (mssql) and AppError causes.
function describeError(error, limit = 4) {
    const parts = [];
    let current = error;
    let depth = 0;

    while (current && depth < limit) {
        if (Array.isArray(current.errors)) {
            for (const nested of current.errors.slice(0, limit)) {
                parts.push(describeError(nested, 1));
            }
        }
        const name = current.name || "Error";
        const message = current.message ? ` ${current.message}` : "";
        parts.push(`${name}${message}`);
        current = current.cause;
        depth += 1;
    }

    return parts.filter(Boolean).join(" <- ");
}

module.exports = { describeError };
