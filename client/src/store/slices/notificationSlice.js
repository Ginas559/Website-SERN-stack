import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import {
  getNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
} from '../../services/notificationService'

const PAGE_LIMIT = 10

function normalizeCount(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export const fetchNotifications = createAsyncThunk(
  'notifications/fetchNotifications',
  async ({ page = 1, limit = PAGE_LIMIT, append = false } = {}, { rejectWithValue }) => {
    try {
      const payload = await getNotifications({ page, limit })
      return { ...payload, append, page, limit }
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const fetchUnreadCount = createAsyncThunk(
  'notifications/fetchUnreadCount',
  async (_, { rejectWithValue }) => {
    try {
      return await getUnreadCount()
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const markAsRead = createAsyncThunk(
  'notifications/markAsRead',
  async (notificationId, { rejectWithValue }) => {
    try {
      return await markNotificationRead(notificationId)
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const markAllAsRead = createAsyncThunk(
  'notifications/markAllAsRead',
  async (_, { rejectWithValue }) => {
    try {
      return await markAllNotificationsRead()
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

const initialState = {
  items: [],
  unreadCount: 0,
  total: 0,
  page: 1,
  totalPages: 0,
  loading: false,
  loadingMore: false,
  error: null,
}

function upsertById(state, notification) {
  const index = state.items.findIndex((item) => item.id === notification.id)
  if (index === -1) {
    state.items.unshift(notification)
    state.total += 1
    return
  }
  state.items[index] = { ...state.items[index], ...notification }
}

const notificationSlice = createSlice({
  name: 'notifications',
  initialState,
  reducers: {
    receiveRealtimeNotification(state, action) {
      const notification = action.payload?.notification
      const unreadCount = normalizeCount(action.payload?.unreadCount, state.unreadCount)
      if (notification && notification.id !== undefined && notification.id !== null) {
        upsertById(state, notification)
      }
      state.unreadCount = unreadCount
    },
    applyRealtimeRead(state, action) {
      const { notificationId, readAt } = action.payload || {}
      const target = state.items.find((item) => item.id === notificationId)
      if (target) {
        target.isRead = true
        target.readAt = readAt ?? new Date().toISOString()
      }
      state.unreadCount = normalizeCount(action.payload?.unreadCount, state.unreadCount)
    },
    applyRealtimeReadAll(state) {
      state.items.forEach((item) => {
        item.isRead = true
      })
      state.unreadCount = 0
    },
    clearNotificationsState() {
      return { ...initialState }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state, action) => {
        state.error = null
        if (action.meta.arg?.append) {
          state.loadingMore = true
        } else {
          state.loading = true
        }
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.loading = false
        state.loadingMore = false
        const payload = action.payload || {}
        const incoming = Array.isArray(payload.notifications) ? payload.notifications : []
        if (payload.append) {
          const known = new Set(state.items.map((item) => item.id))
          incoming.forEach((item) => {
            if (known.has(item.id)) return
            known.add(item.id)
            state.items.push(item)
          })
        } else {
          state.items = incoming
        }
        state.unreadCount = normalizeCount(payload.unreadCount, state.unreadCount)
        state.total = normalizeCount(payload.total, state.total)
        state.page = normalizeCount(payload.page, state.page)
        state.totalPages = normalizeCount(payload.totalPages, state.totalPages)
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.loading = false
        state.loadingMore = false
        state.error = action.payload || action.error.message || 'Không tải được thông báo.'
      })
      .addCase(fetchUnreadCount.fulfilled, (state, action) => {
        state.unreadCount = normalizeCount(action.payload?.unreadCount, state.unreadCount)
      })
      .addCase(markAsRead.fulfilled, (state, action) => {
        const notification = action.payload?.notification
        if (notification && notification.id !== undefined) {
          const target = state.items.find((item) => item.id === notification.id)
          if (target) {
            target.isRead = true
            target.readAt = notification.readAt ?? null
          }
        }
        state.unreadCount = normalizeCount(action.payload?.unreadCount, state.unreadCount)
      })
      .addCase(markAllAsRead.fulfilled, (state, action) => {
        state.items.forEach((item) => {
          item.isRead = true
        })
        state.unreadCount = normalizeCount(action.payload?.unreadCount, 0)
      })
      .addCase(markAllAsRead.rejected, (state, action) => {
        state.error = action.payload || action.error.message || 'Không đánh dấu đã đọc được.'
      })
  },
})

export const {
  receiveRealtimeNotification,
  applyRealtimeRead,
  applyRealtimeReadAll,
  clearNotificationsState,
} = notificationSlice.actions

export default notificationSlice.reducer
