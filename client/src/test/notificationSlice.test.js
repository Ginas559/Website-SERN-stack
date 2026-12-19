import { beforeEach, describe, expect, it, vi } from 'vitest'
import notificationReducer, {
  fetchNotifications,
  fetchUnreadCount,
  markAsRead,
  markAllAsRead,
  receiveRealtimeNotification,
  applyRealtimeRead,
  applyRealtimeReadAll,
  clearNotificationsState,
} from '../store/slices/notificationSlice'
import { formatRelativeTime } from '../utils/relativeTime'

const { getNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead } = vi.hoisted(() => ({
  getNotifications: vi.fn(),
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))

vi.mock('../services/notificationService', () => ({
  getNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
}))

function notification(id, overrides = {}) {
  return {
    id,
    userId: 'customer-1',
    type: 'ORDER_STATUS_UPDATED',
    category: 'ORDER',
    title: `Thông báo ${id}`,
    body: 'Nội dung',
    metadata: null,
    isRead: false,
    readAt: null,
    createdAt: '2026-12-18T02:00:00.000Z',
    ...overrides,
  }
}

async function runThunk(thunk, arg) {
  return thunk(arg)(vi.fn(), () => ({}), undefined)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Client Unit: notificationSlice realtime reducers', () => {
  it('prepends a new realtime notification and applies the unread count', () => {
    let state = notificationReducer(undefined, receiveRealtimeNotification({
      notification: notification(3),
      unreadCount: 4,
    }))
    state = notificationReducer(state, receiveRealtimeNotification({
      notification: notification(2),
      unreadCount: 5,
    }))

    expect(state.items.map((item) => item.id)).toEqual([2, 3])
    expect(state.total).toBe(2)
    expect(state.unreadCount).toBe(5)
  })

  it('updates an existing notification instead of duplicating it', () => {
    const state = notificationReducer({
      items: [notification(7, { title: 'Cũ' })],
      total: 1,
      unreadCount: 1,
    }, receiveRealtimeNotification({
      notification: notification(7, { title: 'Mới', isRead: true, readAt: '2026-12-18T03:00:00.000Z' }),
      unreadCount: 0,
    }))

    expect(state.items).toHaveLength(1)
    expect(state.items[0].title).toBe('Mới')
    expect(state.items[0].isRead).toBe(true)
    expect(state.total).toBe(1)
    expect(state.unreadCount).toBe(0)
  })

  it('ignores an invalid realtime payload but still refreshes the unread count', () => {
    const state = notificationReducer(
      { items: [notification(1)], total: 1, unreadCount: 9 },
      receiveRealtimeNotification({ notification: null, unreadCount: 2 })
    )

    expect(state.items).toHaveLength(1)
    expect(state.unreadCount).toBe(2)
  })

  it('marks one notification as read from the realtime event', () => {
    const state = notificationReducer({
      items: [notification(1), notification(2)],
      unreadCount: 2,
    }, applyRealtimeRead({ notificationId: 2, readAt: '2026-12-18T04:00:00.000Z', unreadCount: 1 }))

    expect(state.items[1].isRead).toBe(true)
    expect(state.items[1].readAt).toBe('2026-12-18T04:00:00.000Z')
    expect(state.items[0].isRead).toBe(false)
    expect(state.unreadCount).toBe(1)
  })

  it('marks every notification as read on the read-all event', () => {
    const state = notificationReducer({
      items: [notification(1), notification(2)],
      unreadCount: 2,
    }, applyRealtimeReadAll({ readAt: '2026-12-18T05:00:00.000Z' }))

    expect(state.items.every((item) => item.isRead)).toBe(true)
    expect(state.unreadCount).toBe(0)
  })

  it('resets the slice state on logout', () => {
    const dirty = notificationReducer(undefined, receiveRealtimeNotification({
      notification: notification(1),
      unreadCount: 3,
    }))

    expect(dirty.items).toHaveLength(1)
    expect(notificationReducer(dirty, clearNotificationsState())).toEqual({
      items: [],
      unreadCount: 0,
      total: 0,
      page: 1,
      totalPages: 0,
      loading: false,
      loadingMore: false,
      error: null,
    })
  })
})

describe('Client Unit: notificationSlice async thunks', () => {
  it('replaces the list for a non-append fetch', async () => {
    getNotifications.mockResolvedValue({
      notifications: [notification(5), notification(4)],
      unreadCount: 2,
      total: 12,
      page: 1,
      limit: 10,
      totalPages: 2,
    })

    const base = { items: [notification(1)], total: 1, unreadCount: 1, page: 3, totalPages: 9, loading: true }
    const action = await runThunk(fetchNotifications, { page: 1, limit: 10 })
    const state = notificationReducer(base, action)

    expect(getNotifications).toHaveBeenCalledWith({ page: 1, limit: 10 })
    expect(state.items.map((item) => item.id)).toEqual([5, 4])
    expect(state.total).toBe(12)
    expect(state.page).toBe(1)
    expect(state.totalPages).toBe(2)
    expect(state.unreadCount).toBe(2)
    expect(state.loading).toBe(false)
    expect(state.loadingMore).toBe(false)
  })

  it('appends later pages without duplicating known notifications', async () => {
    getNotifications.mockResolvedValue({
      notifications: [notification(3), notification(2), notification(9, { title: 'Bản gốc đã đổi' })],
      unreadCount: 1,
      total: 3,
      page: 2,
      limit: 2,
      totalPages: 2,
    })

    const base = {
      items: [notification(2), notification(1)],
      total: 2,
      unreadCount: 2,
      page: 1,
      totalPages: 1,
      loadingMore: true,
    }
    const action = await runThunk(fetchNotifications, { page: 2, limit: 2, append: true })
    const state = notificationReducer(base, action)

    expect(state.items.map((item) => item.id)).toEqual([2, 1, 3, 9])
    expect(state.items[2].id).toBe(3)
    expect(state.page).toBe(2)
    expect(state.loadingMore).toBe(false)
  })

  it('reports a failed fetch through the error field', async () => {
    getNotifications.mockRejectedValue(new Error('Không tải được thông báo.'))

    const action = await runThunk(fetchNotifications, { page: 1 })
    expect(action.type).toBe('notifications/fetchNotifications/rejected')
    const state = notificationReducer({ loading: true, error: null }, action)
    expect(state.loading).toBe(false)
    expect(state.error).toBe('Không tải được thông báo.')
  })

  it('refreshes only the unread count for fetchUnreadCount', async () => {
    getUnreadCount.mockResolvedValue({ unreadCount: 6 })

    const action = await runThunk(fetchUnreadCount, undefined)
    const state = notificationReducer({ items: [notification(1)], unreadCount: 0 }, action)

    expect(getUnreadCount).toHaveBeenCalledTimes(1)
    expect(state.unreadCount).toBe(6)
    expect(state.items).toHaveLength(1)
  })

  it('marks one notification read through the REST thunk', async () => {
    markNotificationRead.mockResolvedValue({
      notification: notification(2, { isRead: true, readAt: '2026-12-18T06:00:00.000Z' }),
      unreadCount: 1,
    })

    const action = await runThunk(markAsRead, 2)
    const state = notificationReducer({
      items: [notification(1), notification(2)],
      unreadCount: 2,
    }, action)

    expect(markNotificationRead).toHaveBeenCalledWith(2)
    expect(state.items[1].isRead).toBe(true)
    expect(state.items[1].readAt).toBe('2026-12-18T06:00:00.000Z')
    expect(state.unreadCount).toBe(1)
  })

  it('marks the whole list read through the REST thunk', async () => {
    markAllNotificationsRead.mockResolvedValue({ updatedCount: 2, unreadCount: 0 })

    const action = await runThunk(markAllAsRead, undefined)
    const state = notificationReducer({
      items: [notification(1), notification(2)],
      unreadCount: 2,
    }, action)

    expect(markAllNotificationsRead).toHaveBeenCalledTimes(1)
    expect(state.items.every((item) => item.isRead)).toBe(true)
    expect(state.unreadCount).toBe(0)
  })
})

describe('Client Unit: formatRelativeTime', () => {
  const now = new Date('2026-12-18T12:00:00.000Z').getTime()

  it('returns an empty string for unusable input', () => {
    expect(formatRelativeTime(null, now)).toBe('')
    expect(formatRelativeTime(undefined, now)).toBe('')
    expect(formatRelativeTime('', now)).toBe('')
    expect(formatRelativeTime('not-a-date', now)).toBe('')
    expect(formatRelativeTime(new Date('invalid'), now)).toBe('')
  })

  it('covers the second, minute, hour and day buckets', () => {
    expect(formatRelativeTime(now - 5 * 1000, now)).toBe('Vừa xong')
    expect(formatRelativeTime(now - 59 * 1000, now)).toBe('Vừa xong')
    expect(formatRelativeTime(now - 60 * 1000, now)).toBe('1 phút trước')
    expect(formatRelativeTime(now - 59 * 60 * 1000, now)).toBe('59 phút trước')
    expect(formatRelativeTime(now - 60 * 60 * 1000, now)).toBe('1 giờ trước')
    expect(formatRelativeTime(now - 23 * 60 * 60 * 1000, now)).toBe('23 giờ trước')
    expect(formatRelativeTime(now - 24 * 60 * 60 * 1000, now)).toBe('1 ngày trước')
    expect(formatRelativeTime(now - 29 * 24 * 60 * 60 * 1000, now)).toBe('29 ngày trước')
  })

  it('falls back to the short date after thirty days', () => {
    expect(formatRelativeTime(now - 30 * 24 * 60 * 60 * 1000, now)).toBe('18/11/2026')
    expect(formatRelativeTime('2026-11-01T00:00:00.000Z', now)).toBe('01/11/2026')
  })
})
