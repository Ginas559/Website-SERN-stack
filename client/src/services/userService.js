import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

function updateProfile(data, imageFile) {
  if (!imageFile) return axiosClient.put('/users/profile', data)
  const request = createImageUploadRequest(data, imageFile)
  return axiosClient.put('/users/profile', request.data, request.config)
}

const userService = {
  getAdminUsers: (params = {}) => axiosClient.get('/admin/users', { params }),
  getAdminUserById: (id) => axiosClient.get(`/admin/users/${id}`),
  createStaffAccount: (data) => axiosClient.post('/admin/users/staff', data),
  getManagerStaff: (params = {}) => axiosClient.get('/users/staff', { params }),
  changeUserStatus: (id, data) => axiosClient.patch(`/admin/users/${id}/status`, data),
  blockUser: (id, data) => axiosClient.patch(`/admin/users/${id}/block`, data),
  restoreUser: (id) => axiosClient.patch(`/admin/users/${id}/restore`),
  transferStaffBranch: (id, data) => axiosClient.patch(`/admin/users/staff/${id}/branch`, data),
  changeStaffRole: (id, data) => axiosClient.patch(`/admin/users/staff/${id}/role`, data),
  getProfile: () => axiosClient.get('/users/profile'),
  updateProfile,
  getAccountStatus: () => axiosClient.get('/users/status'),
}

export default userService

