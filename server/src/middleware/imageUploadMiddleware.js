const multer = require("multer");
const AppError = require("../utils/AppError");

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const multipartUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_IMAGE_SIZE_BYTES,
        files: 1,
        fields: 1,
        fieldSize: 64 * 1024,
    },
});

function mapUploadError(error) {
    if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
            return new AppError("Ảnh tải lên không được vượt quá 5 MB.", 413);
        }
        if (error.code === "LIMIT_UNEXPECTED_FILE" || error.code === "LIMIT_FILE_COUNT") {
            return new AppError("Chỉ chấp nhận một file ảnh trong trường imageFile.", 400);
        }
        return new AppError("Dữ liệu tải ảnh lên không hợp lệ.", 400);
    }
    return error;
}

async function validateImageFile(file) {
    if (!allowedImageTypes.has(file.mimetype)) {
        throw new AppError("Định dạng ảnh được hỗ trợ là JPEG, PNG hoặc WebP.", 400);
    }

    const { fileTypeFromBuffer } = await import("file-type");
    const detectedType = await fileTypeFromBuffer(file.buffer);
    if (!detectedType || detectedType.mime !== file.mimetype || !allowedImageTypes.has(detectedType.mime)) {
        throw new AppError("Nội dung file không khớp với định dạng ảnh được khai báo.", 400);
    }
}

function imageUploadMiddleware(req, res, next) {
    if (!req.is("multipart/form-data")) {
        return next();
    }

    multipartUpload.single("imageFile")(req, res, async (uploadError) => {
        if (uploadError) {
            return next(mapUploadError(uploadError));
        }

        try {
            if (typeof req.body?.payload !== "string") {
                throw new AppError("Payload của yêu cầu tải ảnh không hợp lệ.", 400);
            }

            const payload = JSON.parse(req.body.payload);
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new AppError("Payload của yêu cầu tải ảnh phải là một object JSON.", 400);
            }

            req.body = payload;
            if (req.file) {
                await validateImageFile(req.file);
            }
            return next();
        } catch (error) {
            return next(error instanceof SyntaxError
                ? new AppError("Payload JSON của yêu cầu tải ảnh không hợp lệ.", 400)
                : error);
        }
    });
}

module.exports = {
    MAX_IMAGE_SIZE_BYTES,
    imageUploadMiddleware,
};
