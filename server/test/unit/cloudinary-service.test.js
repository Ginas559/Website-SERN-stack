const assert = require("node:assert/strict");
const { Writable } = require("node:stream");
const { test } = require("node:test");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();
process.env.CLOUDINARY_URL = "cloudinary://123456:test-secret@unit-test-cloud";

const cloudinary = require("cloudinary").v2;
const cloudinaryService = require("../../src/services/cloudinaryService");

const uploadedAssetResult = {
    secure_url: "https://res.cloudinary.com/unit-test-cloud/image/upload/website/books/test-id.png",
    public_id: "website/books/test-id",
};

function stubSuccessfulUpload(stubs, result = uploadedAssetResult) {
    stubs.stub(cloudinary.uploader, "upload_stream", (options, callback) => {
        const stream = new Writable({
            write(chunk, encoding, done) {
                done();
            },
        });
        stream.on("finish", () => callback(null, result));
        return stream;
    });
}

test("uploads an image buffer into the validated managed folder", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let uploadOptions;
    stubs.stub(cloudinary.uploader, "upload_stream", (options, callback) => {
        uploadOptions = options;
        const stream = new Writable({
            write(chunk, encoding, done) {
                done();
            },
        });
        stream.on("finish", () => callback(null, uploadedAssetResult));
        return stream;
    });

    const asset = await cloudinaryService.uploadImage(Buffer.from("image"), "website/books");

    assert.equal(asset.secureUrl, uploadedAssetResult.secure_url);
    assert.equal(asset.publicId, uploadedAssetResult.public_id);
    assert.equal(asset.managed, true);
    assert.equal(uploadOptions.resource_type, "image");
    assert.equal(uploadOptions.folder, "website/books");
    assert.deepEqual(uploadOptions.allowed_formats, ["jpg", "jpeg", "png", "webp"]);
});

test("deletes an uploaded managed image after a database write failure", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubSuccessfulUpload(stubs);
    let deletedPublicId;
    stubs.stub(cloudinary.uploader, "destroy", async (publicId) => {
        deletedPublicId = publicId;
        return { result: "ok" };
    });
    const databaseError = new Error("database write failed");

    await assert.rejects(
        cloudinaryService.persistUploadedImage(Buffer.from("image"), "website/books", async () => {
            throw databaseError;
        }),
        (error) => error === databaseError
    );
    assert.equal(deletedPublicId, uploadedAssetResult.public_id);
});

test("does not delete an asset without verified managed ownership", async () => {
    await assert.rejects(
        cloudinaryService.deleteUploadedImage({
            managed: false,
            publicId: "website/books/not-owned",
        }),
        (error) => error.statusCode === 403
    );
});

test("cleans up an upload when its URL cannot fit the existing database column", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    stubSuccessfulUpload(stubs, {
        ...uploadedAssetResult,
        secure_url: `https://res.cloudinary.com/unit-test-cloud/${"a".repeat(300)}`,
    });
    let deleted = false;
    stubs.stub(cloudinary.uploader, "destroy", async () => {
        deleted = true;
        return { result: "ok" };
    });

    await assert.rejects(
        cloudinaryService.persistUploadedImage(Buffer.from("image"), "website/books", async () => null),
        (error) => error.statusCode === 422
    );
    assert.equal(deleted, true);
});

test("keeps the existing persistence path when no file is supplied", async () => {
    const result = await cloudinaryService.persistUploadedImage(null, "website/books", async (url) => url);
    assert.equal(result, null);
});

test("accepts a numbered chat conversation folder", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let uploadOptions;
    stubs.stub(cloudinary.uploader, "upload_stream", (options, callback) => {
        uploadOptions = options;
        const stream = new Writable({
            write(chunk, encoding, done) {
                done();
            },
        });
        stream.on("finish", () => callback(null, {
            secure_url: "https://res.cloudinary.com/unit-test-cloud/image/upload/website/chat/12/photo.png",
            public_id: "website/chat/12/photo",
        }));
        return stream;
    });

    const asset = await cloudinaryService.uploadImage(Buffer.from("image"), "website/chat/12");

    assert.equal(uploadOptions.folder, "website/chat/12");
    assert.equal(asset.publicId, "website/chat/12/photo");
    assert.equal(asset.managed, true);
});

test("rejects malformed chat folders before contacting Cloudinary", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let uploadAttempts = 0;
    stubs.stub(cloudinary.uploader, "upload_stream", () => {
        uploadAttempts += 1;
        return new Writable({ write(chunk, encoding, done) { done(); } });
    });

    for (const folder of [
        "website/chat/abc",
        "website/chat/../books",
        "website/chat",
        "website/chat/12/extra",
        "website/chat/-1",
    ]) {
        await assert.rejects(
            cloudinaryService.uploadImage(Buffer.from("image"), folder),
            (error) => error.statusCode === 500
                && error.message === "Thư mục lưu ảnh không hợp lệ.",
            `folder ${folder} must be rejected`
        );
    }
    assert.equal(uploadAttempts, 0);
});

test("accepts the shared community folder and its uuid subfolder", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    const folders = [];
    stubs.stub(cloudinary.uploader, "upload_stream", (options, callback) => {
        folders.push(options.folder);
        const stream = new Writable({
            write(chunk, encoding, done) {
                done();
            },
        });
        stream.on("finish", () => callback(null, {
            secure_url: `https://res.cloudinary.com/unit-test-cloud/image/upload/${options.folder}/photo.png`,
            public_id: `${options.folder}/photo`,
        }));
        return stream;
    });

    const plain = await cloudinaryService.uploadImage(Buffer.from("image"), "website/community");
    const nested = await cloudinaryService.uploadImage(
        Buffer.from("image"),
        "website/community/11111111-1111-4111-8111-111111111111"
    );

    assert.deepEqual(folders, [
        "website/community",
        "website/community/11111111-1111-4111-8111-111111111111",
    ]);
    assert.equal(plain.publicId, "website/community/photo");
    assert.equal(nested.publicId, "website/community/11111111-1111-4111-8111-111111111111/photo");
    assert.equal(nested.managed, true);
});

test("rejects malformed community folders before contacting Cloudinary", async (t) => {
    const stubs = createStubManager();
    t.after(() => stubs.restoreAll());
    let uploadAttempts = 0;
    stubs.stub(cloudinary.uploader, "upload_stream", () => {
        uploadAttempts += 1;
        return new Writable({ write(chunk, encoding, done) { done(); } });
    });

    for (const folder of [
        "website/community/../books",
        "website/community/11111111-1111-4111-8111-111111111111/extra",
        "website/communityposts",
    ]) {
        await assert.rejects(
            cloudinaryService.uploadImage(Buffer.from("image"), folder),
            (error) => error.statusCode === 500
                && error.message === "Thư mục lưu ảnh không hợp lệ.",
            `folder ${folder} must be rejected`
        );
    }
    assert.equal(uploadAttempts, 0);
});
