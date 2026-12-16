/**
 * Shared raw T-SQL fragments and SQL Server numeric limits.
 *
 * These values are byte-identical to the strings that were previously duplicated
 * inline across the model/service/route layers, so extracting them does not change
 * the generated queries.
 */

// SQL Server INT upper bound. Used to reject out-of-range ids before they reach T-SQL.
const MAX_INT32 = 2147483647;

// Employee branch-scope guard appended to dbo.orders queries.
// Requires an @employeeId input parameter and correlates against dbo.orders.branch_id.
const BRANCH_SCOPE_EXISTS = `EXISTS (
            SELECT 1
            FROM dbo.Users AS employee
            INNER JOIN dbo.branches AS branch ON branch.id = employee.branch_id
            WHERE employee.id = @employeeId
              AND employee.role = 'Employee'
              AND employee.isDelete = 0
              AND employee.isVerified = 1
              AND employee.branch_id = dbo.orders.branch_id
              AND branch.isDelete = 0
              AND branch.is_active = 1
        )`;

module.exports = {
    MAX_INT32,
    BRANCH_SCOPE_EXISTS
};
