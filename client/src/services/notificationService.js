import axiosClient from './axiosClient'

function unwrapResponse(response) {
  return response?.data ?? response
}

export async function getNotifications({ page = 1, limit = 10 } = {}) {
  return unwrapResponse(await axiosClient.get('/notifications', { params: { page, limit } }))
}

export async function getUnreadCount() {
  return unwrapResponse(await axiosClient.get('/notifications/unread-count'))
}

export async function markNotificationRead(id) {
  return unwrapResponse(await axiosClient.patch(`/notifications/${encodeURIComponent(id)}/read`))
}

export async function markAllNotificationsRead() {
  return unwrapResponse(await axiosClient.patch('/notifications/read-all'))
}
