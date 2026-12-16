export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024

const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

export function validateImageFile(file) {
  if (!allowedImageTypes.has(file.type)) {
    return 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.'
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return 'Ảnh tải lên không được vượt quá 5 MB.'
  }
  return ''
}

export function createImageUploadRequest(payload, imageFile) {
  const formData = new FormData()
  formData.append('payload', JSON.stringify(payload))
  formData.append('imageFile', imageFile)
  return {
    data: formData,
    config: { headers: { 'Content-Type': 'multipart/form-data' } },
  }
}
