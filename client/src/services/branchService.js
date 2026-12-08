import axiosClient from './axiosClient'

const branchService = {
  getPublicBranches: () => axiosClient.get('/branches'),
  getAdminBranches: () => axiosClient.get('/admin/branches'),
}

export default branchService
