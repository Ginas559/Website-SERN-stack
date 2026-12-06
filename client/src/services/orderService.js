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
  getOrderDetails: (orderId) => axiosClient.get(`/orders/${orderId}`),
  cancelOrder: (orderId, reason = '', currentStatus = null) =>
    axiosClient.patch(`/orders/${orderId}/cancel`, {
      reason,
      ...(currentStatus !== null && currentStatus !== undefined ? { currentStatus } : {}),
    }),
  reorder: (orderId) => axiosClient.post(`/orders/${orderId}/reorder`),
  getAdminOrders: (params = {}) => axiosClient.get('/orders/admin', { params }),
  getGhnTrackingDetails: (orderId) => axiosClient.get(`/orders/${orderId}/ghn-tracking`),
  getAdminGhnTrackingDetails: (orderId) => axiosClient.get(`/orders/admin/${orderId}/ghn-tracking`),
  updateOrderStatus: (orderId, data) => axiosClient.patch(`/orders/${orderId}/status`, data),
  assignOrderToShipper: (orderId, data) => axiosClient.post(`/orders/admin/${orderId}/assignment`, data),
}

export default orderService

