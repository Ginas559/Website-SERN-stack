IF OBJECT_ID(N'dbo.Users', N'U') IS NULL OR OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    ;THROW 51030, 'Cannot harden branch staff authorization: dbo.Users and dbo.branches are required.', 1;
END;

DECLARE @firstBranchId INT;
SELECT TOP (1) @firstBranchId = id
FROM dbo.branches
WHERE isDelete = 0
ORDER BY id ASC;

IF @firstBranchId IS NULL
BEGIN
    ;THROW 51031, 'Cannot backfill internal staff: no non-deleted branch exists in dbo.branches.', 1;
END;

-- Preflight legacy nulls against the deterministic target before changing any data.
IF EXISTS (
    SELECT EffectiveBranchId
    FROM (
        SELECT COALESCE(branch_id, @firstBranchId) AS EffectiveBranchId
        FROM dbo.Users
        WHERE role = 'Manager'
          AND isDelete = 0
    ) AS managerAssignments
    GROUP BY EffectiveBranchId
    HAVING COUNT_BIG(1) > 1
)
BEGIN
    ;THROW 51032, 'Cannot enforce one Manager per branch: duplicate active Manager assignments exist after legacy backfill. Resolve them manually.', 1;
END;

UPDATE dbo.Users
SET branch_id = @firstBranchId,
    updatedAt = SYSUTCDATETIME()
WHERE role IN ('Manager', 'Employee', 'Shipper')
  AND branch_id IS NULL;

-- An active branch must have exactly one verified, non-deleted Manager.
IF EXISTS (
    SELECT 1
    FROM dbo.branches AS branch
    WHERE branch.isDelete = 0
      AND branch.is_active = 1
      AND (
          SELECT COUNT_BIG(1)
          FROM dbo.Users AS manager
          WHERE manager.branch_id = branch.id
            AND manager.role = 'Manager'
            AND manager.isVerified = 1
            AND manager.isDelete = 0
      ) <> 1
)
BEGIN
    ;THROW 51033, 'Cannot enforce branch Manager lifecycle: every active branch must have exactly one verified, non-deleted Manager. Resolve active branch data before applying this migration.', 1;
END;

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_users_internal_staff_branch_required'
      AND parent_object_id = OBJECT_ID(N'dbo.Users')
)
BEGIN
    ALTER TABLE dbo.Users DROP CONSTRAINT CK_users_internal_staff_branch_required;
END;

ALTER TABLE dbo.Users WITH CHECK
ADD CONSTRAINT CK_users_internal_staff_branch_required
CHECK (role NOT IN ('Manager', 'Employee', 'Shipper') OR branch_id IS NOT NULL);

IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'UX_users_one_live_manager_per_branch'
      AND object_id = OBJECT_ID(N'dbo.Users')
)
BEGIN
    DROP INDEX UX_users_one_live_manager_per_branch ON dbo.Users;
END;

CREATE UNIQUE NONCLUSTERED INDEX UX_users_one_live_manager_per_branch
    ON dbo.Users(branch_id)
    WHERE role = 'Manager'
      AND isDelete = 0
      AND branch_id IS NOT NULL;

DECLARE @activeDefaultConstraint sysname;
SELECT TOP (1) @activeDefaultConstraint = dc.name
FROM sys.default_constraints AS dc
INNER JOIN sys.columns AS col
    ON col.object_id = dc.parent_object_id
   AND col.column_id = dc.parent_column_id
WHERE dc.parent_object_id = OBJECT_ID(N'dbo.branches')
  AND col.name = N'is_active';

IF @activeDefaultConstraint IS NOT NULL
BEGIN
    DECLARE @dropActiveDefaultSql NVARCHAR(MAX);
    SET @dropActiveDefaultSql = N'ALTER TABLE dbo.branches DROP CONSTRAINT ' + QUOTENAME(@activeDefaultConstraint);
    EXEC sys.sp_executesql @dropActiveDefaultSql;
END;

ALTER TABLE dbo.branches
ADD CONSTRAINT DF_branches_is_active DEFAULT (0) FOR is_active;
