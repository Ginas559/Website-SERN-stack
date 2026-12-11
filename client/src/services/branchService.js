import axiosClient from './axiosClient'

const branchService = {
  getPublicBranches: () => axiosClient.get('/branches'),
  getAdminBranches: () => axiosClient.get('/admin/branches'),
  createAdminBranch: (payload) => axiosClient.post('/admin/branches', payload),
  updateAdminBranch: (branchId, payload) => axiosClient.put(`/admin/branches/${branchId}`, payload),
  deleteAdminBranch: (branchId) => axiosClient.delete(`/admin/branches/${branchId}`),
  getBranchInventory: (branchId, params) => axiosClient.get(`/admin/branches/${branchId}/inventory`, { params }),
  updateBranchInventoryItem: (branchId, bookId, quantity) =>
    axiosClient.put(`/admin/branches/${branchId}/inventory/${bookId}`, { quantity }),
}

export default branchService
