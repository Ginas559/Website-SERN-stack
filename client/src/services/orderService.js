import axiosClient from './axiosClient'

const orderService = {
  getShippingRule: () => axiosClient.get('/orders/shipping-rule'),
  createOrder: (data) => axiosClient.post('/orders', data),
  getPaymentUrl: (orderId, returnUrl) => axiosClient.post(`/orders/${orderId}/payment-url`, { returnUrl }),
  verifyPaymentReturn: (searchString) => {
    const cleanQuery = searchString.startsWith('?') ? searchString.slice(1) : searchString
    return axiosClient.get(`/orders/vnpay/return?${cleanQuery}`)
  },
  getUserOrders: (params = {}) => axiosClient.get('/orders', { params }),
  getEmployeeOrders: (params = {}) => axiosClient.get('/orders/staff', { params }),
  getEmployeeOrderDetails: (orderId) => axiosClient.get(`/orders/staff/${orderId}`),
  updateEmployeeOrderStatus: (orderId, data) => axiosClient.patch(`/orders/staff/${orderId}/status`, data),
  getOrderDetails: (orderId) => axiosClient.get(`/orders/${orderId}`),
  cancelOrder: (orderId, reason = '', currentStatus = null) =>
    axiosClient.patch(`/orders/${orderId}/cancel`, {
      reason,
      ...(currentStatus !== null && currentStatus !== undefined ? { currentStatus } : {}),
    }),
  reorder: (orderId) => axiosClient.post(`/orders/${orderId}/reorder`),
  getAdminOrders: (params = {}) => axiosClient.get('/orders/admin', { params }),
  updateOrderStatus: (orderId, data) => axiosClient.patch(`/orders/${orderId}/status`, data),
  // KAN-203: luồng cập nhật trạng thái / phân công shipper dùng chung AdminDashboard
  // cho Manager & Employee (server ép chi nhánh theo tài khoản).
  updateAdminOrderStatus: (orderId, data) => axiosClient.patch(`/orders/admin/${orderId}/status`, data),
  assignAdminOrderToShipper: (orderId, data) => axiosClient.post(`/orders/admin/${orderId}/assign-shipper`, data),
  assignOrderToShipper: (orderId, data) => axiosClient.post(`/orders/admin/${orderId}/assignment`, data),
}

export default orderService

