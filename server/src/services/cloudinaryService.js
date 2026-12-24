const { randomUUID } = require("crypto");
const { Readable } = require("stream");
const cloudinary = require("cloudinary").v2;
const { cloudinaryUrl } = require("../config/config");
const AppError = require("../utils/AppError");

function getConfiguredClient() {
    if (!cloudinaryUrl) {
        throw new AppError("Cloudinary chưa được cấu hình trên máy chủ.", 503);
    }

    try {
        const configuration = cloudinary.config();
        if (!configuration.cloud_name || !configuration.api_key || !configuration.api_secret) {
            throw new Error("Missing Cloudinary configuration");
        }
        return cloudinary;
    } catch {
        throw new AppError("Cấu hình Cloudinary trên máy chủ không hợp lệ.", 503);
    }
}

function validateManagedFolder(folder) {
    if (
        typeof folder !== "string"
        || !/^website\/(?:books|categories|avatars\/[0-9a-f-]{36}|chat\/\d+|community(?:\/[0-9a-f-]{36})?|delivery-proofs\/[0-9a-f-]{36})$/i.test(folder)
    ) {
        throw new AppError("Thư mục lưu ảnh không hợp lệ.", 500);
    }
}

function uploadBuffer(client, buffer, folder) {
    return new Promise((resolve, reject) => {
        const uploadStream = client.uploader.upload_stream(
            {
                resource_type: "image",
                folder,
                public_id: randomUUID(),
                unique_filename: false,
                overwrite: false,
                allowed_formats: ["jpg", "jpeg", "png", "webp"],
            },
            (error, result) => {
                if (error) {
                    return reject(new AppError("Không thể tải ảnh lên Cloudinary.", 502, error));
                }
                if (!result?.secure_url || !result?.public_id) {
                    return reject(new AppError("Cloudinary không trả về thông tin ảnh hợp lệ.", 502));
                }
                return resolve({
                    secureUrl: result.secure_url,
                    publicId: result.public_id,
                    managed: true,
                });
            }
        );

        Readable.from([buffer]).pipe(uploadStream);
    });
}

async function uploadImage(buffer, folder) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new AppError("File ảnh không hợp lệ.", 400);
    }
    validateManagedFolder(folder);
    const client = getConfiguredClient();
    return uploadBuffer(client, buffer, folder);
}

async function deleteUploadedImage(asset) {
    if (
        !asset?.managed
        || typeof asset.publicId !== "string"
        || !asset.publicId.startsWith("website/")
    ) {
        throw new AppError("Không thể xác minh quyền sở hữu ảnh Cloudinary.", 403);
    }

    const client = getConfiguredClient();
    try {
        const result = await client.uploader.destroy(asset.publicId, { resource_type: "image" });
        if (result?.result !== "ok" && result?.result !== "not found") {
            throw new Error("Cloudinary did not confirm asset deletion");
        }
    } catch (error) {
        throw new AppError("Không thể xóa ảnh tải lên chưa được lưu.", 502, error);
    }
}

async function cleanupUploadedImage(asset) {
    try {
        await deleteUploadedImage(asset);
    } catch (error) {
        console.error({
            event: "cloudinary_upload_cleanup_failed",
            publicId: asset.publicId,
            error,
        });
    }
}

async function persistUploadedImage(buffer, folder, persist) {
    if (!buffer) {
        return persist(null);
    }

    const asset = await uploadImage(buffer, folder);
    if (asset.secureUrl.length > 255) {
        await cleanupUploadedImage(asset);
        throw new AppError("URL ảnh Cloudinary vượt quá giới hạn lưu trữ hiện tại.", 422);
    }

    try {
        return await persist(asset.secureUrl);
    } catch (error) {
        await cleanupUploadedImage(asset);
        throw error;
    }
}

module.exports = {
    uploadImage,
    deleteUploadedImage,
    persistUploadedImage,
};
