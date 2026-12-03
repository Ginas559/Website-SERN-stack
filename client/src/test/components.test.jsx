import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import CartSummary from '../components/CartSummary'
import EmptyCart from '../components/EmptyCart'
import BookCard from '../components/BookCard'

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

describe('Client UI/Component Flow Tests', () => {
  it('TC-FE-UI-01: CartSummary hien thi mien phi ship, trang thai nut checkout va goi callback', async () => {
    const user = userEvent.setup()
    const onCheckout = vi.fn()
    const onContinue = vi.fn()

    render(
      <CartSummary
        selectedCount={2}
        subtotal={300000}
        shippingFee={0}
        total={300000}
        onCheckout={onCheckout}
        onContinueShopping={onContinue}
        isCheckingOut={false}
      />
    )

    expect(screen.getByText('2 cuốn sách')).toBeInTheDocument()
    expect(screen.getByText('Miễn phí')).toBeInTheDocument()

    const checkoutBtn = screen.getByRole('button', { name: 'Tiến hành đặt hàng' })
    expect(checkoutBtn).toBeEnabled()
    await user.click(checkoutBtn)
    expect(onCheckout).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: /Tiếp tục xem sách/ }))
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('TC-FE-UI-02: CartSummary khoa nut dat hang khi selectedCount = 0 (ca bien)', () => {
    render(
      <CartSummary
        selectedCount={0}
        subtotal={0}
        shippingFee={0}
        total={0}
        onCheckout={() => {}}
        onContinueShopping={() => {}}
        isCheckingOut={false}
      />
    )

    expect(screen.getByRole('button', { name: 'Tiến hành đặt hàng' })).toBeDisabled()
  })

  it('TC-FE-UI-03: EmptyCart hien thi thong diep va nut quay lai mua sam', async () => {
    const user = userEvent.setup()
    const onExplore = vi.fn()
    render(<EmptyCart onExploreBooks={onExplore} />)

    expect(screen.getByText('Giỏ hàng đang trống')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tiếp tục mua sắm' }))
    expect(onExplore).toHaveBeenCalledTimes(1)
  })

  it('TC-FE-UI-04: BookCard tinh gia sau giam, chon sach va bam yeu thich', async () => {
    const user = userEvent.setup()
    const onSelectBook = vi.fn()
    const onToggleFavorite = vi.fn()
    const store = configureStore({
      reducer: {
        wishlist: (state = { items: [] }) => state,
      },
    })

    const book = {
      id: 101,
      title: 'Design Patterns',
      author: 'GoF',
      price: 200000,
      discount: 25,
      quantity: 5,
      categories: [{ name: 'CNTT' }],
    }

    render(
      <Provider store={store}>
        <BookCard
          book={book}
          onSelectBook={onSelectBook}
          onToggleFavorite={onToggleFavorite}
        />
      </Provider>
    )

    expect(screen.getByText('Design Patterns')).toBeInTheDocument()
    expect(screen.getByText(/150\.000\s*đ/)).toBeInTheDocument()

    const favBtn = screen.getByRole('button', { name: 'Thêm vào yêu thích' })
    await user.click(favBtn)
    expect(onToggleFavorite).toHaveBeenCalledWith(book, true)

    await user.click(screen.getByRole('button', { name: 'Xem chi tiết' }))
    expect(onSelectBook).toHaveBeenCalledWith(101)
  })

  it('TC-FE-UI-05: BookCard luu guestWishlist vao localStorage khi chua dang nhap', async () => {
    const user = userEvent.setup()
    const store = configureStore({
      reducer: {
        wishlist: (state = { items: [] }) => state,
      },
    })
    const book = { id: 202, title: 'Refactoring', author: 'Martin Fowler', price: 120000, discount: 0, quantity: 3 }
    render(
      <Provider store={store}>
        <BookCard book={book} />
      </Provider>
    )

    await user.click(screen.getByRole('button', { name: 'Thêm vào yêu thích' }))
    const saved = JSON.parse(localStorage.getItem('guestWishlist') || '[]')
    expect(saved).toHaveLength(1)
    expect(saved[0].id).toBe(202)
  })
})
