const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../../src/config/connectDB");

const originalConnectDB = database.connectDB;
const queries = [];

class FakeRequest {
    input(name, type, value) {
        this[name] = value;
        return this;
    }

    async query(queryText) {
        queries.push({ queryText, inputs: this });
        return { recordset: [] };
    }
}

database.connectDB = async () => ({ request: () => new FakeRequest() });
const chatModel = require("../../src/models/chatModel");

after(() => {
    database.connectDB = originalConnectDB;
});

async function queryForRole(role, branchId = null) {
    queries.length = 0;
    await chatModel.listConversations(
        { id: "authenticated-user", role, branchId },
        { page: 1, limit: 30 }
    );
    return queries[0].queryText;
}

async function accessibleQueryForRole(role, branchId = null) {
    queries.length = 0;
    await chatModel.findAccessibleConversation(
        { id: "authenticated-user", role, branchId },
        21,
        null,
        "shared"
    );
    return queries[0];
}

test("Customer list scope is limited to owned branch conversations", async () => {
    const queryText = await queryForRole("Customer");
    assert.match(queryText, /c\.conversation_type = 'CUSTOMER_BRANCH'/);
    assert.match(queryText, /c\.customer_id = @userId/);
    assert.doesNotMatch(queryText, /EMPLOYEE_MANAGER|ADMIN_MANAGER/);
});

test("Employee list scope includes current-branch support and same-branch Employee–Manager only", async () => {
    const queryText = await queryForRole("Employee", 7);
    assert.match(queryText, /c\.branch_id = @branchId/);
    assert.match(queryText, /current_branch\.is_active = 1/);
    assert.match(queryText, /c\.conversation_type = 'EMPLOYEE_MANAGER'/);
    assert.match(queryText, /peer\.role = 'Manager'/);
    assert.doesNotMatch(queryText, /c\.conversation_type = 'ADMIN_MANAGER'/);
    assert.match(queryText, /actor_user\.isDelete = 0/);
    assert.match(queryText, /actor_user\.isVerified = 1/);
});

test("conversation lookup binds the authenticated Employee branch and uses branch-based support access", async () => {
    const { queryText, inputs } = await accessibleQueryForRole("Employee", 7);
    const customerBranchScope = queryText.match(
        /c\.conversation_type = 'CUSTOMER_BRANCH'[\s\S]*?\)\s+OR/
    );

    assert.equal(inputs.userId, "authenticated-user");
    assert.equal(inputs.role, "Employee");
    assert.equal(inputs.branchId, 7);
    assert.equal(inputs.conversationId, 21);
    assert.match(queryText, /c\.id = @conversationId/);
    assert.match(queryText, /actor_user\.isDelete = 0/);
    assert.match(queryText, /c\.branch_id = @branchId/);
    assert.ok(customerBranchScope);
    assert.doesNotMatch(customerBranchScope[0], /ConversationMembers/);
});

test("conversation lookup keeps Manager and Admin direct-chat predicates", async () => {
    const manager = await accessibleQueryForRole("Manager", 7);
    const admin = await accessibleQueryForRole("Admin");

    assert.match(manager.queryText, /c\.conversation_type = 'EMPLOYEE_MANAGER'/);
    assert.match(manager.queryText, /c\.conversation_type = 'ADMIN_MANAGER'/);
    assert.match(manager.queryText, /peer\.role = 'Employee'/);
    assert.match(manager.queryText, /peer\.role = 'Admin'/);
    assert.match(manager.queryText, /peer\.branch_id = @branchId/);
    assert.match(admin.queryText, /c\.conversation_type = 'ADMIN_MANAGER'/);
    assert.match(admin.queryText, /peer\.role = 'Manager'/);
    assert.doesNotMatch(admin.queryText, /c\.conversation_type = 'EMPLOYEE_MANAGER'/);
});

test("Manager and Admin list predicates are restricted to direct member relationships", async () => {
    const managerQuery = await queryForRole("Manager", 7);
    assert.match(managerQuery, /c\.conversation_type = 'EMPLOYEE_MANAGER'/);
    assert.match(managerQuery, /c\.conversation_type = 'ADMIN_MANAGER'/);
    assert.doesNotMatch(managerQuery, /c\.conversation_type = 'CUSTOMER_BRANCH'/);

    const adminQuery = await queryForRole("Admin");
    assert.match(adminQuery, /c\.conversation_type = 'ADMIN_MANAGER'/);
    assert.match(adminQuery, /peer\.role = 'Manager'/);
    assert.doesNotMatch(adminQuery, /c\.conversation_type = 'EMPLOYEE_MANAGER'/);
    assert.doesNotMatch(adminQuery, /c\.conversation_type = 'CUSTOMER_BRANCH'/);
});

test("Shipper access predicate cannot match conversations", async () => {
    const queryText = await queryForRole("Shipper");
    assert.match(queryText, /1 = 0/);
});

test("branch manager lookup is scoped to verified active-branch Managers", async () => {
    queries.length = 0;
    await chatModel.listBranchManagers(7);

    assert.equal(queries[0].inputs.branchId, 7);
    assert.match(queries[0].queryText, /role = 'Manager'/);
    assert.match(queries[0].queryText, /branch_id = @branchId/);
    assert.match(queries[0].queryText, /isDelete = 0/);
    assert.match(queries[0].queryText, /isVerified = 1/);
    assert.match(queries[0].queryText, /current_branch\.is_active = 1/);
});

test("Manager direct-chat contacts are limited to active verified Admins", async () => {
    queries.length = 0;
    await chatModel.listChatAdmins();

    assert.match(queries[0].queryText, /role = 'Admin'/);
    assert.match(queries[0].queryText, /isDelete = 0/);
    assert.match(queries[0].queryText, /isVerified = 1/);
});

test("message history query includes sender identity and role", async () => {
    queries.length = 0;
    await chatModel.listMessages(12, { beforeId: 25, limit: 30 });

    assert.equal(queries[0].inputs.conversationId, 12);
    assert.equal(queries[0].inputs.beforeId, 25);
    assert.match(queries[0].queryText, /LEFT JOIN dbo\.Users AS sender ON sender\.id = msg\.sender_id/);
    assert.match(queries[0].queryText, /sender\.full_name AS senderName/);
    assert.match(queries[0].queryText, /sender\.role AS senderRole/);
});
