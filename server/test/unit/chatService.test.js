const { test, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../../src/config/connectDB");

const originalConnectDB = database.connectDB;
const originalTransaction = database.sql.Transaction;
const transactions = [];

class FakeTransaction {
    constructor() {
        this.events = [];
        transactions.push(this);
    }

    async begin() {
        this.events.push("begin");
    }

    async commit() {
        this.events.push("commit");
    }

    async rollback() {
        this.events.push("rollback");
    }
}

database.connectDB = async () => ({});
database.sql.Transaction = FakeTransaction;

const chatModel = require("../../src/models/chatModel");
const chatService = require("../../src/services/chatService");
const originals = new Map();

function stub(methodName, replacement) {
    if (!originals.has(methodName)) originals.set(methodName, chatModel[methodName]);
    chatModel[methodName] = replacement;
}

function restoreStubs() {
    for (const [methodName, original] of originals) {
        chatModel[methodName] = original;
    }
    originals.clear();
    transactions.length = 0;
}

afterEach(restoreStubs);

const employeeId = "c52aa39c-f168-48e1-a357-44049ea7c219";
const managerId = "d1b3c5a7-e82a-46f8-b9c0-27a1b3c5d7e9";
const messageId = "e8f62e61-5fd5-49f4-a4bd-9b7508de2ee3";

function user(id, role, branchId = null) {
    return {
        id,
        role,
        username: `username-${role}`,
        fullName: `Full Name ${role}`,
        branchId,
        branchIsDeleted: branchId === null ? null : 0,
        branchIsActive: branchId === null ? null : 1,
        isDelete: 0,
        isVerified: 1
    };
}

test("conversation authorization uses the current DB user and shared conversation predicate", async () => {
    const employee = user(employeeId, "Employee", 7);
    let accessLookup;
    stub("getUserContext", async (id) => {
        assert.equal(id, employeeId);
        return employee;
    });
    stub("findAccessibleConversation", async (...args) => {
        accessLookup = args;
        return { id: 21 };
    });

    const result = await chatService.authorizeConversationAccess(employeeId, 21);

    assert.deepEqual(result, { conversationId: 21 });
    assert.equal(accessLookup[0], employee);
    assert.equal(accessLookup[1], 21);
    assert.equal(accessLookup[2], transactions[0]);
    assert.equal(accessLookup[3], "shared");
    assert.equal(transactions[0].events.at(-1), "commit");
});

test("conversation authorization rejects inaccessible conversations and unsupported users", async () => {
    let accessCalls = 0;
    stub("getUserContext", async (id) => id === "customer-1"
        ? user(id, "Customer")
        : user(id, "Shipper"));
    stub("findAccessibleConversation", async () => {
        accessCalls += 1;
        return null;
    });

    await assert.rejects(
        () => chatService.authorizeConversationAccess("customer-1", 22),
        (error) => error.statusCode === 404
    );
    await assert.rejects(
        () => chatService.authorizeConversationAccess("shipper-1", 22),
        (error) => error.statusCode === 403
    );

    assert.equal(accessCalls, 1);
    assert.deepEqual(transactions.map((transaction) => transaction.events.at(-1)), ["rollback", "rollback"]);
});

test("conversation authorization rejects an Employee at an inactive branch", async () => {
    const inactiveEmployee = {
        ...user(employeeId, "Employee", 7),
        branchIsActive: 0
    };
    let accessCalls = 0;
    stub("getUserContext", async () => inactiveEmployee);
    stub("findAccessibleConversation", async () => {
        accessCalls += 1;
        return { id: 21 };
    });

    await assert.rejects(
        () => chatService.authorizeConversationAccess(employeeId, 21),
        (error) => error.statusCode === 403
    );
    assert.equal(accessCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("direct conversation is reused for the same pair and relationship type", async () => {
    const employee = user(employeeId, "Employee", 7);
    const manager = user(managerId, "Manager", 7);
    let storedConversation = null;
    let createCalls = 0;
    let memberCalls = 0;

    stub("getUserContext", async (id) => id.toLowerCase() === employeeId ? employee : manager);
    stub("findDirectConversation", async () => storedConversation);
    stub("createConversation", async (details) => {
        createCalls += 1;
        storedConversation = { id: 21, ...details };
        return storedConversation;
    });
    stub("addMember", async () => {
        memberCalls += 1;
    });

    const first = await chatService.openDirectConversation(employeeId, managerId);
    const second = await chatService.openDirectConversation(employeeId, managerId);

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(createCalls, 1);
    assert.equal(memberCalls, 2);
    assert.deepEqual(transactions.map((transaction) => transaction.events.at(-1)), ["commit", "commit"]);
});

test("Customer can reopen an existing conversation for a branch that is no longer active", async () => {
    const existing = { id: 18, conversationType: "CUSTOMER_BRANCH", branchId: 7 };
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("getBranch", async () => ({ id: 7, isActive: 0, isDelete: 1 }));
    stub("findCustomerBranchConversation", async () => existing);
    let createCalls = 0;
    stub("createConversation", async () => {
        createCalls += 1;
    });

    const result = await chatService.openBranchConversation("customer-1", 7);

    assert.equal(result.created, false);
    assert.equal(result.conversation.id, 18);
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "commit");
});

test("Customer cannot create a new conversation for an inactive branch", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("getBranch", async () => ({ id: 7, isActive: 0, isDelete: 0 }));
    stub("findCustomerBranchConversation", async () => null);
    let createCalls = 0;
    stub("createConversation", async () => {
        createCalls += 1;
    });

    await assert.rejects(
        () => chatService.openBranchConversation("customer-1", 7),
        (error) => error.statusCode === 404
    );
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("direct Employee–Manager creation rejects different current branches", async () => {
    stub("getUserContext", async (id) => id.toLowerCase() === employeeId
        ? user(employeeId, "Employee", 7)
        : user(managerId, "Manager", 8));
    let createCalls = 0;
    stub("createConversation", async () => {
        createCalls += 1;
    });

    await assert.rejects(
        () => chatService.openDirectConversation(employeeId, managerId),
        (error) => error.statusCode === 403
    );
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("Employee can look up Managers only from their current active branch", async () => {
    const managers = [{ id: managerId, fullName: "Branch Manager", role: "Manager" }];
    stub("getUserContext", async () => user(employeeId, "Employee", 7));
    stub("listBranchManagers", async (branchId) => {
        assert.equal(branchId, 7);
        return managers;
    });

    assert.deepEqual(await chatService.listBranchManagers(employeeId), { items: managers });
});

test("non-Employees cannot look up branch Managers", async () => {
    stub("getUserContext", async () => user(managerId, "Manager", 7));
    let lookupCalls = 0;
    stub("listBranchManagers", async () => {
        lookupCalls += 1;
        return [];
    });

    await assert.rejects(
        () => chatService.listBranchManagers(managerId),
        (error) => error.statusCode === 403
    );
    assert.equal(lookupCalls, 0);
});

test("Manager can look up active Admin contacts", async () => {
    const admins = [{ id: "admin-1", fullName: "Admin", role: "Admin" }];
    stub("getUserContext", async () => user(managerId, "Manager", 7));
    stub("listChatAdmins", async () => admins);

    assert.deepEqual(await chatService.listChatAdmins(managerId), { items: admins });
});

test("non-Managers cannot look up Admin contacts", async () => {
    stub("getUserContext", async () => user(employeeId, "Employee", 7));
    let lookupCalls = 0;
    stub("listChatAdmins", async () => {
        lookupCalls += 1;
        return [];
    });

    await assert.rejects(
        () => chatService.listChatAdmins(employeeId),
        (error) => error.statusCode === 403
    );
    assert.equal(lookupCalls, 0);
});

test("a concurrent direct-conversation unique conflict returns the existing pair thread", async () => {
    const employee = user(employeeId, "Employee", 7);
    const manager = user(managerId, "Manager", 7);
    let lookupCalls = 0;
    const existing = { id: 22, conversationType: "EMPLOYEE_MANAGER" };

    stub("getUserContext", async (id) => id.toLowerCase() === employeeId ? employee : manager);
    stub("findDirectConversation", async () => {
        lookupCalls += 1;
        return lookupCalls === 1 ? null : existing;
    });
    stub("createConversation", async () => {
        throw { number: 2627 };
    });

    const result = await chatService.openDirectConversation(employeeId, managerId);

    assert.equal(result.created, false);
    assert.equal(result.conversation.id, 22);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("message retry returns the saved message and does not insert a duplicate", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("findAccessibleConversation", async () => ({
        id: 4,
        conversationType: "CUSTOMER_BRANCH",
        branchIsActive: 1,
        branchIsDeleted: 0
    }));
    const existing = {
        id: 31,
        content: "Question",
        clientMessageId: messageId
    };
    stub("findMessageByClientId", async () => existing);
    let createCalls = 0;
    stub("createMessage", async () => {
        createCalls += 1;
    });

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "  Question  ",
        clientMessageId: messageId
    });

    assert.equal(result.created, false);
    assert.equal(result.message.id, 31);
    assert.equal(result.message.senderName, "Full Name Customer");
    assert.equal(result.message.senderRole, "Customer");
    assert.equal(createCalls, 0);
    assert.equal(transactions[0].events.at(-1), "commit");
});

test("message idempotency key reused with different content returns conflict", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("findAccessibleConversation", async () => ({
        id: 4,
        conversationType: "CUSTOMER_BRANCH",
        branchIsActive: 1,
        branchIsDeleted: 0
    }));
    stub("findMessageByClientId", async () => ({ id: 31, content: "Original" }));

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "Changed",
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 409 && error.code === "CHAT_IDEMPOTENCY_CONFLICT"
    );
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("Customer can read an inactive branch conversation but cannot send a new message", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("findAccessibleConversation", async () => ({
        id: 4,
        conversationType: "CUSTOMER_BRANCH",
        branchIsActive: 0,
        branchIsDeleted: 0
    }));
    stub("findMessageByClientId", async () => null);
    let insertCalls = 0;
    stub("createMessage", async () => {
        insertCalls += 1;
    });

    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: "Can I still send?",
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 409 && error.code === "CHAT_BRANCH_INACTIVE"
    );
    assert.equal(insertCalls, 0);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("retry of an already saved message remains idempotent after its branch becomes inactive", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("findAccessibleConversation", async () => ({
        id: 4,
        conversationType: "CUSTOMER_BRANCH",
        branchIsActive: 0,
        branchIsDeleted: 0
    }));
    stub("findMessageByClientId", async () => ({ id: 31, content: "Question" }));

    const result = await chatService.sendMessage("customer-1", 4, {
        content: "Question",
        clientMessageId: messageId
    });

    assert.equal(result.created, false);
    assert.equal(result.message.id, 31);
    assert.equal(transactions[0].events.at(-1), "commit");
});

test("Customer message history hides Employee identity while preserving sender role", async () => {
    stub("getUserContext", async (id) => user(id, "Customer"));
    stub("findAccessibleConversation", async () => ({
        id: 4,
        conversationType: "CUSTOMER_BRANCH",
        branchIsActive: 1,
        branchIsDeleted: 0
    }));
    stub("listMessages", async () => [{
        id: 31,
        senderId: employeeId,
        senderName: "Employee A",
        senderUsername: "employee.a",
        senderRole: "Employee",
        content: "Hello"
    }]);

    const result = await chatService.listMessages("customer-1", 4, { limit: 30 });

    assert.equal(result.messages[0].senderRole, "Employee");
    assert.equal(result.messages[0].senderName, null);
    assert.equal(result.messages[0].senderUsername, null);
});

test("Employee outside the current branch scope cannot load the old branch history", async () => {
    stub("getUserContext", async (id) => user(id, "Employee", 8));
    let authorizedUser;
    stub("findAccessibleConversation", async (currentUser) => {
        authorizedUser = currentUser;
        return null;
    });

    await assert.rejects(
        () => chatService.listMessages(employeeId, 4, { limit: 30 }),
        (error) => error.statusCode === 404
    );
    assert.equal(authorizedUser.branchId, 8);
    assert.equal(transactions[0].events.at(-1), "rollback");
});

test("Employee at an inactive branch cannot access or send chat messages", async () => {
    const inactiveEmployee = {
        ...user(employeeId, "Employee", 7),
        branchIsActive: 0
    };
    stub("getUserContext", async () => inactiveEmployee);
    let accessCalls = 0;
    stub("findAccessibleConversation", async () => {
        accessCalls += 1;
        return { id: 4, conversationType: "CUSTOMER_BRANCH" };
    });

    await assert.rejects(
        () => chatService.listMessages(employeeId, 4, { limit: 30 }),
        (error) => error.statusCode === 403
    );
    await assert.rejects(
        () => chatService.sendMessage(employeeId, 4, {
            content: "Message",
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 403
    );

    assert.equal(accessCalls, 0);
    assert.deepEqual(transactions.map((transaction) => transaction.events.at(-1)), ["rollback", "rollback"]);
});

test("message limit is enforced after trimming before opening a database transaction", async () => {
    await assert.rejects(
        () => chatService.sendMessage("customer-1", 4, {
            content: ` ${"x".repeat(2001)} `,
            clientMessageId: messageId
        }),
        (error) => error.statusCode === 400
    );
    assert.equal(transactions.length, 0);
});

test("message content must be nonempty after trimming before opening a transaction", async () => {
    for (const content of ["", " \t "]) {
        await assert.rejects(
            () => chatService.sendMessage("customer-1", 4, {
                content,
                clientMessageId: messageId
            }),
            (error) => error.statusCode === 400
        );
    }

    assert.equal(transactions.length, 0);
});

after(() => {
    database.connectDB = originalConnectDB;
    database.sql.Transaction = originalTransaction;
});
