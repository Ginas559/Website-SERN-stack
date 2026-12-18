import { acquireRealtimeSocket } from './shared/realtimeSocket'

export const NOTIFICATION_EVENTS = Object.freeze({
  new: 'notification:new',
  read: 'notification:read',
  readAll: 'notification:read-all',
})

export function acquireNotificationSocket() {
  return acquireRealtimeSocket({
    missingTokenMessage: 'Không tìm thấy access token cho kết nối thông báo.',
  })
}
