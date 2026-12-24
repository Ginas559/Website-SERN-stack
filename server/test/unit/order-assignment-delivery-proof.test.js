const assert = require("node:assert/strict");
const { afterEach, describe, it } = require("node:test");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const orderAssignmentService = require("../../src/services/orderAssignmentService");
const cloudinaryService = require("../../src/services/cloudinaryService");
const notificationService = require("../../src/services/notificationService");

const ASSIGNMENT_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e501";
const ORDER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e502";
const SHIPPER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e503";
const OTHER_SHIPPER_ID = "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e504";
const IMAGE_FILE = { buffer: Buffer.from("valid-image") };

function stubTransaction(stubs) {
    class FakeTransaction {
        async begin() {}
        async commit() {}
        async rollback() {}
    }
    stubs.stub(sql, "Transaction", FakeTransaction);
    stubs.stub(orderAssignmentModel, "connectDB", async () => ({}));
}

function stubUploadDependencies(stubs, assignmentOverrides = {}, shipperOverrides = {}) {
    const assignment = {
        id: ASSIGNMENT_ID,
        order_id: ORDER_ID,
        shipper_id: SHIPPER_ID,
        status: "ACCEPTED",
        isActive: 1,
        orderStatus: 2,
        orderBranchId: 7,
        delivery_proof_image: null,
        ...assignmentOverrides,
    };
    const shipper = {
        id: SHIPPER_ID,
        role: "Shipper",
        branch_id: 7,
        isVerified: 1,
        isDelete: 0,
        ...shipperOverrides,
    };

    stubTransaction(stubs);
    stubs.stub(orderAssignmentModel, "findUserForAssignment", async () => shipper);
    stubs.stub(orderAssignmentModel, "findUserSnapshot", async () => shipper);
    stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({ id: 7, is_active: 1, isDelete: 0 }));
    stubs.stub(orderAssignmentModel, "findAssignmentWithOrderForUpdate", async () => assignment);
    stubs.stub(orderAssignmentModel, "updateOrderDeliveryProofImage", async () => ({
        id: ORDER_ID,
        status: 2,
        delivery_proof_image: "https://cdn.example/proof.jpg",
    }));
    stubs.stub(cloudinaryService, "persistUploadedImage", async (buffer, folder, persist) => {
        assert.equal(buffer, IMAGE_FILE.buffer);
        assert.equal(folder, `website/delivery-proofs/${ORDER_ID}`);
        return persist("https://cdn.example/proof.jpg");
    });
}

function stubCompleteDependencies(stubs, assignmentOverrides = {}) {
    const assignment = {
        id: ASSIGNMENT_ID,
        order_id: ORDER_ID,
        shipper_id: SHIPPER_ID,
        status: "ACCEPTED",
        isActive: 1,
        orderStatus: 2,
        orderBranchId: 7,
        orderUserId: "6f1c0f2a-1b2c-4d5e-8f90-a1b2c3d4e505",
        payment_method: "VNPAY",
        delivery_proof_image: "https://cdn.example/proof.jpg",
        ...assignmentOverrides,
    };

    stubTransaction(stubs);
    stubs.stub(orderAssignmentModel, "findUserSnapshot", async () => ({
        id: SHIPPER_ID,
        role: "Shipper",
        branch_id: 7,
        isVerified: 1,
        isDelete: 0,
    }));
    stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({ id: 7, is_active: 1, isDelete: 0 }));
    stubs.stub(orderAssignmentModel, "findUserForAssignment", async () => ({
        id: SHIPPER_ID,
        role: "Shipper",
        branch_id: 7,
        isVerified: 1,
        isDelete: 0,
    }));
    stubs.stub(orderAssignmentModel, "findAssignmentWithOrderForUpdate", async () => assignment);
    stubs.stub(orderAssignmentModel, "updateOrderToDelivered", async () => ({
        id: ORDER_ID,
        status: 3,
        delivery_proof_image: assignment.delivery_proof_image,
    }));
    stubs.stub(orderAssignmentModel, "updateCompleted", async () => ({
        id: ASSIGNMENT_ID,
        status: "COMPLETED",
    }));
    stubs.stub(notificationService, "notifyOrderStatusChangeSafe", async () => {});
}

const stubs = createStubManager();
afterEach(() => stubs.restoreAll());

describe("Proof of Delivery upload", () => {
    it("uploads one proof for an accepted active assignment in the same branch", async () => {
        stubUploadDependencies(stubs);

        const result = await orderAssignmentService.uploadDeliveryProof({
            assignmentId: ASSIGNMENT_ID,
            shipperId: SHIPPER_ID,
            imageFile: IMAGE_FILE,
        });

        assert.deepEqual(result, {
            assignmentId: ASSIGNMENT_ID,
            orderId: ORDER_ID,
            deliveryProofImage: "https://cdn.example/proof.jpg",
        });
    });

    for (const [name, assignment, shipper] of [
        ["a different shipper", { shipper_id: OTHER_SHIPPER_ID }, {}],
        ["a different branch", { orderBranchId: 8 }, {}],
        ["an assignment that is not accepted", { status: "ASSIGNED" }, {}],
        ["an inactive assignment", { isActive: 0 }, {}],
        ["an order that is not being delivered", { orderStatus: 1 }, {}],
        ["a completed order", { orderStatus: 3, status: "COMPLETED" }, {}],
        ["a non-shipper account", {}, { role: "Employee" }],
    ]) {
        it(`rejects upload for ${name}`, async () => {
            stubUploadDependencies(stubs, assignment, shipper);

            await assert.rejects(
                () => orderAssignmentService.uploadDeliveryProof({
                    assignmentId: ASSIGNMENT_ID,
                    shipperId: SHIPPER_ID,
                    imageFile: IMAGE_FILE,
                }),
                (error) => [403, 409].includes(error.statusCode)
            );
        });
    }

    it("allows replacing proof while order is still being delivered", async () => {
        stubUploadDependencies(stubs, { delivery_proof_image: "https://cdn.example/existing.jpg" }, {});

        const result = await orderAssignmentService.uploadDeliveryProof({
            assignmentId: ASSIGNMENT_ID,
            shipperId: SHIPPER_ID,
            imageFile: IMAGE_FILE,
        });
        assert.equal(result.deliveryProofImage, "https://cdn.example/proof.jpg");
    });

    it("rejects a missing image before opening a database transaction", async () => {
        await assert.rejects(
            () => orderAssignmentService.uploadDeliveryProof({
                assignmentId: ASSIGNMENT_ID,
                shipperId: SHIPPER_ID,
                imageFile: null,
            }),
            (error) => error.statusCode === 400
        );
    });
});

describe("Proof of Delivery completion", () => {
    it("rejects direct completion when no proof exists", async () => {
        stubCompleteDependencies(stubs, { delivery_proof_image: null });

        await assert.rejects(
            () => orderAssignmentService.completeAssignment({
                assignmentId: ASSIGNMENT_ID,
                shipperId: SHIPPER_ID,
            }),
            (error) => error.statusCode === 400 && /ảnh minh chứng/i.test(error.message)
        );
    });

    it("requires COD collection confirmation even when proof exists", async () => {
        stubCompleteDependencies(stubs, { payment_method: "COD" });

        await assert.rejects(
            () => orderAssignmentService.completeAssignment({
                assignmentId: ASSIGNMENT_ID,
                shipperId: SHIPPER_ID,
                codCollected: false,
            }),
            (error) => error.statusCode === 400 && /COD/i.test(error.message)
        );
    });

    it("completes a proof-backed VNPAY assignment", async () => {
        stubCompleteDependencies(stubs);

        const result = await orderAssignmentService.completeAssignment({
            assignmentId: ASSIGNMENT_ID,
            shipperId: SHIPPER_ID,
        });

        assert.equal(result.status, "COMPLETED");
        assert.equal(result.deliveryProofImage, "https://cdn.example/proof.jpg");
    });

    it("completes a proof-backed COD assignment after collection confirmation", async () => {
        stubCompleteDependencies(stubs, { payment_method: "COD" });

        const result = await orderAssignmentService.completeAssignment({
            assignmentId: ASSIGNMENT_ID,
            shipperId: SHIPPER_ID,
            codCollected: true,
        });

        assert.equal(result.status, "COMPLETED");
    });
});
