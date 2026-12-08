const { sql, connectDB } = require("../config/connectDB");

const cacheColumns = "address_key, address, lat, lng, distance_km, duration_min, source, is_approximate, createdAt, updatedAt";

async function findByAddressKey(addressKey) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("address_key", sql.Char(64), String(addressKey))
        .query(`SELECT ${cacheColumns} FROM dbo.shipping_distance_cache WHERE address_key = @address_key`);
    return result.recordset[0] || null;
}

async function saveDistance(entry) {
    const pool = await connectDB();
    await pool.request()
        .input("address_key", sql.Char(64), String(entry.addressKey))
        .input("address", sql.NVarChar(500), String(entry.address).slice(0, 500))
        .input("lat", sql.Float, entry.lat === null || entry.lat === undefined ? null : Number(entry.lat))
        .input("lng", sql.Float, entry.lng === null || entry.lng === undefined ? null : Number(entry.lng))
        .input("distance_km", sql.Decimal(6, 2), entry.distanceKm === null || entry.distanceKm === undefined ? null : Number(entry.distanceKm))
        .input("duration_min", sql.Int, entry.durationMin === null || entry.durationMin === undefined ? null : Math.round(Number(entry.durationMin)))
        .input("source", sql.VarChar(20), String(entry.source || "UNKNOWN").slice(0, 20))
        .input("is_approximate", sql.Bit, entry.isApproximate ? 1 : 0)
        .query(`
            UPDATE dbo.shipping_distance_cache
            SET address = @address,
                lat = @lat,
                lng = @lng,
                distance_km = @distance_km,
                duration_min = @duration_min,
                source = @source,
                is_approximate = @is_approximate,
                updatedAt = SYSUTCDATETIME()
            WHERE address_key = @address_key;

            IF @@ROWCOUNT = 0
            BEGIN
                INSERT INTO dbo.shipping_distance_cache (address_key, address, lat, lng, distance_km, duration_min, source, is_approximate, createdAt, updatedAt)
                VALUES (@address_key, @address, @lat, @lng, @distance_km, @duration_min, @source, @is_approximate, SYSUTCDATETIME(), SYSUTCDATETIME());
            END;
        `);
}

module.exports = {
    findByAddressKey,
    saveDistance
};