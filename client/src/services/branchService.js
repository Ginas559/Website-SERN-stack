import axiosClient from './axiosClient'

const branchService = {
  getPublicBranches: () => axiosClient.get('/branches'),
}

export default branchService
