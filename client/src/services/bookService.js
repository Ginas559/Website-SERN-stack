import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

function createRequest(url, method, data, imageFile) {
  const request = imageFile ? createImageUploadRequest(data, imageFile) : { data, config: undefined }
  return axiosClient({ url, method, data: request.data, ...request.config })
}

const fetchPublicBooks = (params) => axiosClient.get('/books', { params })

const bookService = {
  getAll: fetchPublicBooks,
  getPublicBooks: fetchPublicBooks,
  semanticSearch: (payload, config) => axiosClient.post('/books/semantic-search', payload, config),
  getById: (id) => axiosClient.get(`/books/${id}`),
  getByIsbn: (isbn) => axiosClient.get(`/books/isbn/${encodeURIComponent(isbn)}`),
  getAdminBooks: (params) => axiosClient.get('/admin/books', { params }),
  create: (data, imageFile) => createRequest('/admin/books', 'post', data, imageFile),
  update: (id, data, imageFile) => createRequest(`/admin/books/${id}`, 'put', data, imageFile),
  updateStatus: (id, isDelete) => axiosClient.patch(`/admin/books/${id}/status`, { isDelete }),
}

export default bookService
