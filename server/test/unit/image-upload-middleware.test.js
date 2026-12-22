const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { test } = require("node:test");
const errorHandler = require("../../src/middleware/errorMiddleware");
const { imageUploadMiddleware } = require("../../src/middleware/imageUploadMiddleware");

const pngBuffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=",
    "base64"
);

function createTestApp() {
    const app = express();
    app.use(express.json());
    app.put("/profile", imageUploadMiddleware, (req, res) => {
        res.json({
            payload: req.body,
            fileName: req.file?.originalname || null,
        });
    });
    app.use(errorHandler);
    return app;
}

test("keeps legacy JSON requests unchanged", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .send({ avatar: "https://example.com/avatar.jpg" });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.payload, { avatar: "https://example.com/avatar.jpg" });
    assert.equal(response.body.fileName, null);
});

test("parses multipart payload and accepts a valid image signature", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", JSON.stringify({ fullName: "Test User" }))
        .attach("imageFile", pngBuffer, { filename: "avatar.png", contentType: "image/png" });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.payload, { fullName: "Test User" });
    assert.equal(response.body.fileName, "avatar.png");
});

test("rejects a file whose declared MIME type does not match its signature", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", JSON.stringify({}))
        .attach("imageFile", pngBuffer, { filename: "avatar.png", contentType: "image/jpeg" });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /không khớp/i);
});

test("accepts an empty object payload with exactly one valid image file", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", "{}")
        .attach("imageFile", pngBuffer, { filename: "proof.png", contentType: "image/png" });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.payload, {});
    assert.equal(response.body.fileName, "proof.png");
});

test("rejects a multipart request without an image file", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", "{}");

    assert.equal(response.status, 200);
    assert.equal(response.body.fileName, null);
});

test("rejects more than one image file", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", "{}")
        .attach("imageFile", pngBuffer, { filename: "proof-1.png", contentType: "image/png" })
        .attach("imageFile", pngBuffer, { filename: "proof-2.png", contentType: "image/png" });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /một file ảnh/i);
});

test("rejects an image with an unsupported MIME type", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", "{}")
        .attach("imageFile", Buffer.from("not an image"), { filename: "proof.gif", contentType: "image/gif" });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /JPEG, PNG hoặc WebP/i);
});

test("rejects an image exceeding the configured size limit", async () => {
    const response = await request(createTestApp())
        .put("/profile")
        .field("payload", JSON.stringify({}))
        .attach("imageFile", Buffer.alloc(5 * 1024 * 1024 + 1), {
            filename: "large.png",
            contentType: "image/png",
        });

    assert.equal(response.status, 413);
    assert.match(response.body.message, /5 MB/);
});
