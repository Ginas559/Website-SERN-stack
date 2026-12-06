import { describe, it, expect, vi, beforeEach } from 'vitest'
import cartReducer, {
  fetchCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
  validateCart,
  syncGuestCart,
} from '../store/slices/cartSlice'
import cartService from '../services/cartService'

describe('Client Unit: cartSlice', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('TC-FE-SLICE-01: trang thai khoi tao mac dinh cua cartSlice', () => {
    const state = cartReducer(undefined, { type: '@@INIT' })
    expect(state.items).toEqual([])
    expect(state.total).toBe(0)
    expect(state.loading).toBe(false)
  })

  it('TC-FE-SLICE-02: fetchCart.fulfilled cap nhat items va tong tien', async () => {
    vi.spyOn(cartService, 'getCart').mockResolvedValue({
      items: [{ bookId: 1, title: 'Clean Code', quantity: 2, total: 180000 }],
      total: 180000,
      totalQuantity: 2,
      shippingFee: 25000,
    })

    const dispatch = vi.fn()
    const thunk = fetchCart()
    const result = await thunk(dispatch, () => ({}), undefined)
    const nextState = cartReducer(undefined, result)

    expect(nextState.items).toHaveLength(1)
    expect(nextState.total).toBe(180000)
    expect(nextState.totalQuantity).toBe(2)
  })

  it('TC-FE-SLICE-03: addToCart.rejected va removeFromCart.fulfilled xu ly trang thai dung', async () => {
    vi.spyOn(cartService, 'addItem').mockRejectedValue(new Error('Vượt quá tồn kho'))
    const dispatch = vi.fn()
    const rejectedAction = await addToCart({ bookId: 1, quantity: 99 })(dispatch, () => ({}), undefined)
    const stateAfterErr = cartReducer(undefined, rejectedAction)
    expect(stateAfterErr.error).toBe('Vượt quá tồn kho')

    vi.spyOn(cartService, 'removeItem').mockResolvedValue({
      items: [],
      total: 0,
      totalQuantity: 0,
      shippingFee: 0,
    })
    const removedAction = await removeFromCart(1)(dispatch, () => ({}), undefined)
    const stateAfterRemove = cartReducer(stateAfterErr, removedAction)
    expect(stateAfterRemove.items).toEqual([])
    expect(stateAfterRemove.total).toBe(0)
  })

  it('TC-FE-SLICE-04: updateCartItem, clearCart, validateCart va syncGuestCart', async () => {
    const dispatch = vi.fn()
    vi.spyOn(cartService, 'updateQuantity').mockResolvedValue({
      items: [{ bookId: 1, quantity: 5, total: 500000 }],
      total: 500000,
      totalQuantity: 5,
    })
    const updAction = await updateCartItem({ bookId: 1, quantity: 5 })(dispatch, () => ({}), undefined)
    const s1 = cartReducer(undefined, updAction)
    expect(s1.totalQuantity).toBe(5)

    vi.spyOn(cartService, 'validateCart').mockResolvedValue({ valid: true })
    const valAction = await validateCart()(dispatch, () => ({}), undefined)
    const s2 = cartReducer(s1, valAction)
    expect(s2.loading).toBe(false)

    vi.spyOn(cartService, 'clearCart').mockResolvedValue({ items: [], total: 0, totalQuantity: 0 })
    const clrAction = await clearCart()(dispatch, () => ({}), undefined)
    const s3 = cartReducer(s2, clrAction)
    expect(s3.items).toEqual([])

    localStorage.setItem('guestCart', JSON.stringify([{ bookId: 2, quantity: 1 }]))
    vi.spyOn(cartService, 'addItem').mockResolvedValue({})
    vi.spyOn(cartService, 'getCart').mockResolvedValue({ items: [{ bookId: 2, quantity: 1 }], total: 100000, totalQuantity: 1 })
    const syncAction = await syncGuestCart()(dispatch, () => ({}), undefined)
    const s4 = cartReducer(s3, syncAction)
    expect(s4.items).toHaveLength(1)
    expect(localStorage.getItem('guestCart')).toBeNull()
  })

  it('TC-FE-SLICE-04A: giu lai cac san pham guest cart dong bo that bai', async () => {
    localStorage.clear()
    const guestItems = [
      { bookId: 1, quantity: 2 },
      { bookId: 2, quantity: 1 },
    ]
    localStorage.setItem('guestCart', JSON.stringify(guestItems))
    vi.spyOn(cartService, 'addItem').mockImplementation(async (bookId) => {
      if (bookId === 2) throw new Error('H?t t?n kho')
      return {}
    })
    vi.spyOn(cartService, 'getCart').mockResolvedValue({ items: [{ bookId: 1, quantity: 2 }], total: 100000, totalQuantity: 2 })

    const action = await syncGuestCart()(vi.fn(), () => ({}), undefined)
    const state = cartReducer(undefined, action)

    expect(JSON.parse(localStorage.getItem('guestCart'))).toEqual([{ bookId: 2, quantity: 1 }])
    expect(action.payload.guestSyncWarning).toContain('1 s?n ph?m')
    expect(state.syncWarning).toBe(action.payload.guestSyncWarning)
  })

  it('TC-FE-SLICE-05: xu ly pending va rejected cho fetchCart, updateCartItem, removeFromCart, clearCart', async () => {
    const dispatch = vi.fn()
    const pendingState = cartReducer(undefined, { type: fetchCart.pending.type })
    expect(pendingState.loading).toBe(true)

    vi.spyOn(cartService, 'getCart').mockRejectedValue(new Error('Fetch error'))
    const r1 = await fetchCart()(dispatch, () => ({}), undefined)
    expect(cartReducer(pendingState, r1).error).toBe('Fetch error')

    vi.spyOn(cartService, 'updateQuantity').mockRejectedValue(new Error('Update error'))
    const r2 = await updateCartItem({ bookId: 1, quantity: 2 })(dispatch, () => ({}), undefined)
    expect(cartReducer(pendingState, r2).error).toBe('Update error')

    vi.spyOn(cartService, 'removeItem').mockRejectedValue(new Error('Remove error'))
    const r3 = await removeFromCart(1)(dispatch, () => ({}), undefined)
    expect(cartReducer(pendingState, r3).error).toBe('Remove error')

    vi.spyOn(cartService, 'clearCart').mockRejectedValue(new Error('Clear error'))
    const r4 = await clearCart()(dispatch, () => ({}), undefined)
    expect(cartReducer(pendingState, r4).error).toBe('Clear error')
  })
})
