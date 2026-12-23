const { sql, connectDB } = require("../config/connectDB");
const AppError = require("../utils/AppError");

const branchColumns = "id, code, name, address, phone, province_id, province_name, district_id, district_name, ward_code, ward_name, ghn_shop_id, lat, lng, is_default, is_active, isDelete, createdAt, updatedAt";

function isUniqueViolation(error) {
    return error && (error.number === 2601 || error.number === 2627);
}

async function findAll({ activeOnly = false } = {}) {
    const pool = await connectDB();
    const whereClause = activeOnly ? "WHERE isDelete = 0 AND is_active = 1" : "WHERE isDelete = 0";
    const result = await pool.request().query(`SELECT ${branchColumns} FROM dbo.branches ${whereClause} ORDER BY createdAt DESC, id DESC`);
    return result.recordset;
}

async function findById(id, { includeDeleted = false } = {}) {
    const pool = await connectDB();
    const whereClause = includeDeleted ? "WHERE id = @id" : "WHERE id = @id AND isDelete = 0";
    const result = await pool.request()
        .input("id", sql.Int, id)
        .query(`SELECT TOP 1 ${branchColumns} FROM dbo.branches ${whereClause}`);
    return result.recordset[0] || null;
}

async function findByCode(code) {
    const pool = await connectDB();
    const result = await pool.request()
        .input("code", sql.VarChar(20), code)
        .query(`SELECT TOP 1 ${branchColumns} FROM dbo.branches WHERE code = @code AND isDelete = 0`);
    return result.recordset[0] || null;
}

async function findDefault() {
    const pool = await connectDB();
    const result = await pool.request().query(`SELECT TOP 1 ${branchColumns} FROM dbo.branches WHERE is_default = 1 AND isDelete = 0 ORDER BY id ASC`);
    return result.recordset[0] || null;
}

async function create({
    code,
    name,
    address,
    phone = null,
    provinceId = 202,
    provinceName = "TP. Hồ Chí Minh",
    districtId,
    districtName = null,
    wardCode = null,
    wardName = null,
    ghnShopId = null,
    lat = null,
    lng = null,
    isActive = false
}) {
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const insertResult = await new sql.Request(transaction)
            .input("code", sql.VarChar(20), code)
            .input("name", sql.NVarChar(255), name)
            .input("address", sql.NVarChar(500), address)
            .input("phone", sql.VarChar(20), phone)
            .input("province_id", sql.Int, provinceId)
            .input("province_name", sql.NVarChar(100), provinceName)
            .input("district_id", sql.Int, districtId)
            .input("district_name", sql.NVarChar(100), districtName)
            .input("ward_code", sql.VarChar(50), wardCode)
            .input("ward_name", sql.NVarChar(100), wardName)
            .input("ghn_shop_id", sql.VarChar(50), ghnShopId)
            .input("lat", sql.Float, lat === null || lat === undefined ? null : Number(lat))
            .input("lng", sql.Float, lng === null || lng === undefined ? null : Number(lng))
            .input("is_active", sql.Bit, isActive ? 1 : 0)
            .query(`
                INSERT INTO dbo.branches (
                    code, name, address, phone, province_id, province_name,
                    district_id, district_name, ward_code, ward_name, ghn_shop_id, lat, lng, is_active
                )
                OUTPUT INSERTED.*
                VALUES (
                    @code, @name, @address, @phone, @province_id, @province_name,
                    @district_id, @district_name, @ward_code, @ward_name, @ghn_shop_id, @lat, @lng, @is_active
                )
            `);
        const createdBranch = insertResult.recordset[0];

        await new sql.Request(transaction)
            .input("branch_id", sql.Int, createdBranch.id)
            .query(`
                INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
                SELECT @branch_id, b.id, 0
                FROM dbo.books b
                WHERE NOT EXISTS (
                    SELECT 1
                    FROM dbo.branch_inventory bi
                    WHERE bi.branch_id = @branch_id AND bi.book_id = b.id
                )
            `);

        await transaction.commit();
        return createdBranch;
    } catch (error) {
        try {
            await transaction.rollback();
        } catch {
            void 0;
        }
        if (isUniqueViolation(error)) {
            throw new AppError("Mã chi nhánh đã tồn tại.", 409, error);
        }
        throw error;
    }
}

async function findByIdForUpdate(id, transaction) {
    const result = await new sql.Request(transaction)
        .input("id", sql.Int, id)
        .query(`SELECT TOP 1 ${branchColumns}
                FROM dbo.branches WITH (UPDLOCK, HOLDLOCK)
                WHERE id = @id AND isDelete = 0`);
    return result.recordset[0] || null;
}

async function findInternalStaffForUpdate(branchId, transaction) {
    const result = await new sql.Request(transaction)
        .input("branchId", sql.Int, branchId)
        .query(`SELECT TOP 1 id, role, isVerified, isDelete
                FROM dbo.Users WITH (UPDLOCK, HOLDLOCK)
                WHERE branch_id = @branchId
                  AND role IN ('Manager', 'Employee', 'Shipper')
                ORDER BY id ASC`);
    return result.recordset[0] || null;
}

async function countVerifiedManagers(branchId, transaction) {
    const result = await new sql.Request(transaction)
        .input("branchId", sql.Int, branchId)
        .query(`SELECT COUNT_BIG(1) AS total
                FROM dbo.Users WITH (UPDLOCK, HOLDLOCK)
                WHERE branch_id = @branchId
                  AND role = 'Manager'
                  AND isVerified = 1
                  AND isDelete = 0`);
    return Number(result.recordset[0]?.total || 0);
}

async function update(id, fields = {}, transaction = null) {
    const pool = transaction ? null : await connectDB();
    const executor = transaction || pool;
    const existing = transaction
        ? await findByIdForUpdate(id, transaction)
        : await findById(id, { includeDeleted: false });
    if (!existing) return null;

    const nextCode = fields.code !== undefined ? fields.code : existing.code;
    const nextName = fields.name !== undefined ? fields.name : existing.name;
    const nextAddress = fields.address !== undefined ? fields.address : existing.address;
    const nextPhone = fields.phone !== undefined ? fields.phone : existing.phone;
    const nextProvinceId = fields.provinceId !== undefined ? fields.provinceId : existing.province_id;
    const nextProvinceName = fields.provinceName !== undefined ? fields.provinceName : existing.province_name;
    const nextDistrictId = fields.districtId !== undefined ? fields.districtId : existing.district_id;
    const nextDistrictName = fields.districtName !== undefined ? fields.districtName : existing.district_name;
    const nextWardCode = fields.wardCode !== undefined ? fields.wardCode : existing.ward_code;
    const nextWardName = fields.wardName !== undefined ? fields.wardName : existing.ward_name;
    const nextGhnShopId = fields.ghnShopId !== undefined ? fields.ghnShopId : existing.ghn_shop_id;
    const nextLat = fields.lat !== undefined ? fields.lat : existing.lat;
    const nextLng = fields.lng !== undefined ? fields.lng : existing.lng;
    const nextIsActive = fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : existing.is_active;

    try {
        const result = await new sql.Request(executor)
            .input("id", sql.Int, id)
            .input("code", sql.VarChar(20), nextCode)
            .input("name", sql.NVarChar(255), nextName)
            .input("address", sql.NVarChar(500), nextAddress)
            .input("phone", sql.VarChar(20), nextPhone)
            .input("province_id", sql.Int, nextProvinceId)
            .input("province_name", sql.NVarChar(100), nextProvinceName)
            .input("district_id", sql.Int, nextDistrictId)
            .input("district_name", sql.NVarChar(100), nextDistrictName)
            .input("ward_code", sql.VarChar(50), nextWardCode)
            .input("ward_name", sql.NVarChar(100), nextWardName)
            .input("ghn_shop_id", sql.VarChar(50), nextGhnShopId)
            .input("lat", sql.Float, nextLat === null || nextLat === undefined ? null : Number(nextLat))
            .input("lng", sql.Float, nextLng === null || nextLng === undefined ? null : Number(nextLng))
            .input("is_active", sql.Bit, nextIsActive)
            .query(`
                UPDATE dbo.branches
                SET code = @code,
                    name = @name,
                    address = @address,
                    phone = @phone,
                    province_id = @province_id,
                    province_name = @province_name,
                    district_id = @district_id,
                    district_name = @district_name,
                    ward_code = @ward_code,
                    ward_name = @ward_name,
                    ghn_shop_id = @ghn_shop_id,
                    lat = @lat,
                    lng = @lng,
                    is_active = @is_active,
                    updatedAt = SYSUTCDATETIME()
                OUTPUT INSERTED.*
                WHERE id = @id AND isDelete = 0
            `);
        return result.recordset[0] || null;
    } catch (error) {
        if (isUniqueViolation(error)) {
            throw new AppError("Mã chi nhánh đã tồn tại.", 409, error);
        }
        throw error;
    }
}

async function getTotalStockByBranch(branchId, transaction = null) {
    const executor = transaction || await connectDB();
    const result = await new sql.Request(executor)
        .input("branch_id", sql.Int, branchId)
        .query(`SELECT ISNULL(SUM(quantity), 0) AS totalStock
                FROM dbo.branch_inventory WITH (UPDLOCK, HOLDLOCK)
                WHERE branch_id = @branch_id`);
    return Number(result.recordset[0]?.totalStock || 0);
}

async function softDelete(id, transaction = null) {
    const executor = transaction || await connectDB();
    const result = await new sql.Request(executor)
        .input("id", sql.Int, id)
        .query(`
            UPDATE dbo.branches
            SET isDelete = 1,
                is_active = 0,
                updatedAt = SYSUTCDATETIME()
            OUTPUT INSERTED.*
            WHERE id = @id AND isDelete = 0 AND is_default = 0
        `);
    return result.recordset[0] || null;
}

async function findStaffRoster() {
    const pool = await connectDB();
    const result = await pool.request().query(`
        SELECT b.id AS branchId,
               COUNT(CASE WHEN u.role = 'Manager' AND u.isVerified = 1 AND u.isDelete = 0 THEN 1 END) AS verifiedManagers,
               COUNT(CASE WHEN u.role = 'Manager' AND u.isVerified = 0 AND u.isDelete = 0 THEN 1 END) AS pendingManagers,
               COUNT(CASE WHEN u.role = 'Employee' AND u.isDelete = 0 THEN 1 END) AS employees,
               COUNT(CASE WHEN u.role = 'Shipper' AND u.isDelete = 0 THEN 1 END) AS shippers,
               MAX(CASE WHEN u.role = 'Manager' AND u.isVerified = 1 AND u.isDelete = 0 THEN u.full_name END) AS managerName
        FROM dbo.branches AS b
        LEFT JOIN dbo.Users AS u ON u.branch_id = b.id
        WHERE b.isDelete = 0
        GROUP BY b.id
    `);
    return result.recordset;
}

module.exports = {
    findAll,
    findById,
    findByIdForUpdate,
    findInternalStaffForUpdate,
    countVerifiedManagers,
    findStaffRoster,
    findByCode,
    findDefault,
    create,
    update,
    getTotalStockByBranch,
    softDelete
};
