import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

function createRequest(url, method, data, imageFile) {
  const request = imageFile ? createImageUploadRequest(data, imageFile) : { data, config: undefined }
  return axiosClient({ url, method, data: request.data, ...request.config })
}

const categoryService = {
  getPublicAll: () => axiosClient.get('/categories'),
  getPublicById: (id) => axiosClient.get(`/categories/${id}`),
  getAll: (params) => axiosClient.get('/admin/categories', { params }),
  getById: (id) => axiosClient.get(`/admin/categories/${id}`),
  create: (data, imageFile) => createRequest('/admin/categories', 'post', data, imageFile),
  update: (id, data, imageFile) => createRequest(`/admin/categories/${id}`, 'put', data, imageFile),
  updateStatus: (id, isDelete) => axiosClient.patch(`/admin/categories/${id}/status`, { isDelete }),
}

export default categoryService
