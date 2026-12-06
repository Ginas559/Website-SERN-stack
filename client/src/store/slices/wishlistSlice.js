import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import wishlistService from '../../services/wishlistService'

export const fetchWishlist = createAsyncThunk(
  'wishlist/fetchWishlist',
  async (_, { rejectWithValue }) => {
    try {
      return await wishlistService.getWishlist()
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const addToWishlist = createAsyncThunk(
  'wishlist/addToWishlist',
  async (bookId, { rejectWithValue }) => {
    try {
      await wishlistService.addItem(bookId)
      return await wishlistService.getWishlist()
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const removeFromWishlist = createAsyncThunk(
  'wishlist/removeFromWishlist',
  async (bookId, { rejectWithValue }) => {
    try {
      await wishlistService.removeItem(bookId)
      return await wishlistService.getWishlist()
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const clearWishlist = createAsyncThunk(
  'wishlist/clearWishlist',
  async (_, { rejectWithValue }) => {
    try {
      await wishlistService.clearWishlist()
      return { items: [], totalItems: 0 }
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

export const syncGuestWishlist = createAsyncThunk(
  'wishlist/syncGuestWishlist',
  async (itemsArg, { rejectWithValue }) => {
    try {
      let itemsToSync = Array.isArray(itemsArg) ? itemsArg : null
      if (!itemsToSync) {
        const raw = localStorage.getItem('guestWishlist')
        if (raw) {
          try {
            const parsed = JSON.parse(raw)
            if (Array.isArray(parsed)) itemsToSync = parsed
          } catch {
            itemsToSync = []
          }
        }
      }

      let pendingItems = Array.isArray(itemsToSync) ? [...itemsToSync] : []
      if (pendingItems.length > 0) {
        for (const item of itemsToSync) {
          const bookId = typeof item === 'number' ? item : (item?.bookId || item?.id)
          if (!bookId) continue

          try {
            await wishlistService.addItem(bookId)
            pendingItems = pendingItems.filter((pendingItem) => pendingItem !== item)
          } catch {
            // Keep failed items in localStorage so the user can retry the sync.
          }

          if (pendingItems.length > 0) {
            localStorage.setItem('guestWishlist', JSON.stringify(pendingItems))
          } else {
            localStorage.removeItem('guestWishlist')
          }
        }

        if (pendingItems.length === 0) {
          localStorage.removeItem('guestWishlist')
        }
      }

      const wishlist = await wishlistService.getWishlist()
      return {
        ...wishlist,
        guestSyncWarning: pendingItems.length > 0
          ? `Ch?a ??ng b? ???c ${pendingItems.length} s?n ph?m kh?i danh s?ch kh?ch; d? li?u v?n ???c gi? ?? th? l?i.`
          : null
      }
    } catch (error) {
      return rejectWithValue(error.message)
    }
  }
)

const initialState = {
  items: [],
  totalItems: 0,
  loading: false,
  hasLoaded: false,
  fetchStatus: 'idle',
  error: null,
  syncWarning: null,
}

const wishlistSlice = createSlice({
  name: 'wishlist',
  initialState,
  reducers: {
    clearWishlistState: (state) => {
      state.items = []
      state.totalItems = 0
      state.loading = false
      state.hasLoaded = false
      state.fetchStatus = 'idle'
      state.error = null
      state.syncWarning = null
    },
    setWishlistItems: (state, action) => {
      state.items = action.payload || []
      state.totalItems = state.items.length
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchWishlist.pending, (state) => {
        state.loading = true
        state.fetchStatus = 'loading'
        state.error = null
      })
      .addCase(fetchWishlist.fulfilled, (state, action) => {
        state.loading = false
        state.hasLoaded = true
        state.fetchStatus = 'succeeded'
        state.items = action.payload?.items || []
        state.totalItems = action.payload?.totalItems || 0
      })
      .addCase(fetchWishlist.rejected, (state, action) => {
        state.loading = false
        state.fetchStatus = 'failed'
        state.error = action.payload
      })
      .addCase(addToWishlist.pending, (state, action) => {
        state.loading = true
        state.error = null
        const targetBookId = Number(action.meta.arg)
        if (targetBookId && !state.items.some((it) => (it.bookId || it.id) === targetBookId)) {
          state.items.push({
            id: targetBookId,
            bookId: targetBookId,
          })
          state.totalItems = state.items.length
        }
      })
      .addCase(addToWishlist.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload?.items || state.items
        state.totalItems = action.payload?.totalItems || state.items.length
      })
      .addCase(addToWishlist.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload
        const targetBookId = Number(action.meta.arg)
        state.items = state.items.filter((it) => (it.bookId || it.id) !== targetBookId)
        state.totalItems = state.items.length
      })
      .addCase(removeFromWishlist.pending, (state, action) => {
        state.error = null
        const targetBookId = Number(action.meta.arg)
        state.items = state.items.filter((it) => (it.bookId || it.id) !== targetBookId)
        state.totalItems = state.items.length
      })
      .addCase(removeFromWishlist.fulfilled, (state, action) => {
        state.items = action.payload?.items || state.items
        state.totalItems = action.payload?.totalItems || state.items.length
      })
      .addCase(removeFromWishlist.rejected, (state, action) => {
        state.error = action.payload
      })
      .addCase(clearWishlist.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(clearWishlist.fulfilled, (state) => {
        state.loading = false
        state.items = []
        state.totalItems = 0
      })
      .addCase(clearWishlist.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload
      })
      .addCase(syncGuestWishlist.pending, (state) => {
        state.loading = true
        state.fetchStatus = 'loading'
        state.error = null
        state.syncWarning = null
      })
      .addCase(syncGuestWishlist.fulfilled, (state, action) => {
        state.loading = false
        state.hasLoaded = true
        state.fetchStatus = 'succeeded'
        state.items = action.payload?.items || []
        state.totalItems = action.payload?.totalItems || 0
        state.syncWarning = action.payload?.guestSyncWarning || null
      })
      .addCase(syncGuestWishlist.rejected, (state, action) => {
        state.loading = false
        state.fetchStatus = 'failed'
        state.error = action.payload
      })
  },
})

export const { clearWishlistState, setWishlistItems } = wishlistSlice.actions
export default wishlistSlice.reducer
