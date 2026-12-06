import { beforeEach, describe, expect, it, vi } from 'vitest'
import wishlistReducer, { syncGuestWishlist } from '../store/slices/wishlistSlice'
import wishlistService from '../services/wishlistService'

describe('Client Unit: wishlist guest sync', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('retains guest wishlist entries whose account sync failed', async () => {
    const guestItems = [1, 2]
    localStorage.setItem('guestWishlist', JSON.stringify(guestItems))
    vi.spyOn(wishlistService, 'addItem').mockImplementation(async (bookId) => {
      if (bookId === 2) throw new Error('Unavailable')
    })
    vi.spyOn(wishlistService, 'getWishlist').mockResolvedValue({
      items: [{ bookId: 1 }],
      totalItems: 1,
    })

    const action = await syncGuestWishlist()(vi.fn(), () => ({}), undefined)
    const state = wishlistReducer(undefined, action)

    expect(JSON.parse(localStorage.getItem('guestWishlist'))).toEqual([2])
    expect(action.payload.guestSyncWarning).toContain('1 sản phẩm')
    expect(state.syncWarning).toBe(action.payload.guestSyncWarning)
  })
})
