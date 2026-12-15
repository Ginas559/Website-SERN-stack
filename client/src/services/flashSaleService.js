import axiosClient from './axiosClient'

const flashSaleService = {
  getAdminFlashSales: () => axiosClient.get('/admin/flash-sales'),
  createFlashSale: (data) => axiosClient.post('/admin/flash-sales', data),
  changeFlashSaleStatus: (id, isDeleted) => axiosClient.patch(`/admin/flash-sales/${id}/status`, { isDeleted }),
}

export default flashSaleService
