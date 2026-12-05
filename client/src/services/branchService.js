import axiosClient from './axiosClient'

const branchService = {
  getPublicBranches: () => axiosClient.get('/branches'),
  getPublicBranchById: (id) => axiosClient.get(`/branches/${id}`),
  adminGetBranches: () => axiosClient.get('/admin/branches'),
  adminCreateBranch: (data) => axiosClient.post('/admin/branches', data),
  adminUpdateBranch: (id, data) => axiosClient.put(`/admin/branches/${id}`, data),
  adminDeleteBranch: (id) => axiosClient.delete(`/admin/branches/${id}`),
  adminGetInventory: (branchId, params) => axiosClient.get(`/admin/branches/${branchId}/inventory`, { params }),
  adminUpdateInventoryItem: (branchId, bookId, quantity) =>
    axiosClient.put(`/admin/branches/${branchId}/inventory/${bookId}`, { quantity }),
}

export default branchService
