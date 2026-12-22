import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import CartSummary from '../components/CartSummary'
import EmptyCart from '../components/EmptyCart'
import BookCard from '../components/BookCard'
import BookDetail from '../components/BookDetail'
import AdminAuditLogTable from '../components/AdminAuditLogTable'
import auditLogService from '../services/auditLogService'

vi.mock('../services/auditLogService', () => ({
  default: { getAdminAuditLogs: vi.fn() },
}))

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

  it('TC-FE-BRANCH-STOCK-01: BookDetail hien thi ton kho cac chi nhanh va bao het hang theo tung chi nhanh', () => {
    const store = configureStore({ reducer: { wishlist: (state = { items: [] }) => state } })
    render(
      <Provider store={store}>
        <BookDetail book={{
          id: 303,
          title: 'Branch Stock Book',
          author: 'Test Author',
          price: 100000,
          quantity: 4,
          categories: [],
          relatedBooks: [],
          branchStocks: [
            { branch_id: 1, branch_code: 'HCM-01', branch_name: 'Chi nhánh Quận 1', branch_address: '1 Nguyễn Huệ', quantity: 4 },
            { branch_id: 2, branch_code: 'HCM-02', branch_name: 'Chi nhánh Quận 3', branch_address: '2 Võ Văn Tần', quantity: 0 },
          ],
        }} />
      </Provider>
    )

    expect(screen.getByRole('region', { name: 'Tồn kho theo chi nhánh' })).toBeInTheDocument()
    expect(screen.getByText('Chi nhánh Quận 1')).toBeInTheDocument()
    expect(screen.getByText('Mã chi nhánh: HCM-01')).toBeInTheDocument()
    expect(screen.getByText('1 Nguyễn Huệ')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Tồn kho theo chi nhánh' })).getByText('Còn 4 cuốn')).toBeInTheDocument()
    expect(screen.getByText('Tạm hết hàng')).toBeInTheDocument()
    expect(screen.getByText('2 Võ Văn Tần')).toBeInTheDocument()
  })

  it('BookDetail giữ snapshot số lượng đã thêm khi selector thay đổi trong lúc request chờ', async () => {
    const user = userEvent.setup()
    let resolveAdd
    const onAddToCart = vi.fn(() => new Promise((resolve) => { resolveAdd = resolve }))
    const store = configureStore({ reducer: { wishlist: (state = { items: [] }) => state } })
    const book = {
      id: 305,
      title: 'Quantity Snapshot Book',
      author: 'Test Author',
      price: 100000,
      quantity: 10,
      categories: [],
      relatedBooks: [],
      branchStocks: [],
    }

    render(
      <Provider store={store}>
        <BookDetail book={book} onAddToCart={onAddToCart} />
      </Provider>
    )

    const increaseButton = screen.getByRole('button', { name: 'Tăng số lượng' })
    for (let count = 1; count < 5; count += 1) {
      await user.click(increaseButton)
    }
    await user.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }))
    expect(onAddToCart).toHaveBeenCalledWith(book, 5)

    await user.click(increaseButton)
    expect(screen.getByRole('spinbutton', { name: 'Số lượng sản phẩm' })).toHaveValue(6)

    resolveAdd()
    expect(await screen.findByRole('status')).toHaveTextContent('Đã thêm 5 cuốn vào giỏ hàng thành công!')

    await user.click(increaseButton)
    expect(screen.getByRole('status')).toHaveTextContent('Đã thêm 5 cuốn vào giỏ hàng thành công!')

    onAddToCart.mockImplementationOnce(() => Promise.resolve())
    await user.click(increaseButton)
    await user.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Đã thêm 8 cuốn vào giỏ hàng thành công!')
    expect(onAddToCart).toHaveBeenLastCalledWith(book, 8)
  })

  it('TC-FE-BRANCH-STOCK-02: BookDetail thong bao khi khong co thong tin chi nhanh dang hoat dong', () => {
    const store = configureStore({ reducer: { wishlist: (state = { items: [] }) => state } })
    render(
      <Provider store={store}>
        <BookDetail book={{ id: 304, title: 'No Branch Stock Book', author: 'Test Author', price: 100000, quantity: 0, categories: [], relatedBooks: [], branchStocks: [] }} />
      </Provider>
    )

    expect(screen.getByText('Hiện chưa có thông tin tồn kho tại các chi nhánh đang hoạt động.')).toBeInTheDocument()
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

  it('TC-FE-UI-AUDIT-01: Audit Log hien thi ban ghi va snapshot', async () => {
    auditLogService.getAdminAuditLogs.mockResolvedValueOnce({
      data: [{
        id: 1,
        createdAt: '2026-12-04T08:00:00.000Z',
        actor_full_name: 'Admin One',
        action: 'UPDATE_BOOK',
        entity_type: 'BOOK',
        entity_id: 42,
        before_data: { title: 'Cu' },
        after_data: { title: 'Moi' },
      }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })

    render(<AdminAuditLogTable />)

    expect(await screen.findByText('UPDATE_BOOK')).toBeInTheDocument()
    expect(screen.getByText('Admin One')).toBeInTheDocument()
    expect(screen.getAllByText('title', { exact: true }).length).toBe(2)
    expect(screen.getAllByText('Cu', { exact: true }).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Moi', { exact: true }).length).toBeGreaterThan(0)
  })

  it('TC-FE-UI-AUDIT-02: Audit Log gui filter va phan trang', async () => {
    auditLogService.getAdminAuditLogs
      .mockResolvedValueOnce({ data: [], pagination: { page: 1, limit: 20, total: 21, totalPages: 2 } })
      .mockResolvedValue({ data: [], pagination: { page: 2, limit: 20, total: 21, totalPages: 2 } })

    const user = userEvent.setup()
    render(<AdminAuditLogTable />)
    await screen.findByText('Chưa có bản ghi audit.')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc hành động' }), 'UPDATE_BOOK')
    await waitFor(() => expect(auditLogService.getAdminAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE_BOOK' })))

    await user.click(screen.getByRole('button', { name: 'Trang sau' }))
    await waitFor(() => expect(auditLogService.getAdminAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })))
  })

  it('TC-FE-UI-AUDIT-02B: Audit Log loc duoc cac hanh dong chi nhan', async () => {
    auditLogService.getAdminAuditLogs.mockResolvedValue({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } })

    const user = userEvent.setup()
    render(<AdminAuditLogTable />)
    await screen.findByText('Chưa có bản ghi audit.')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc hành động' }), 'ACTIVATE_BRANCH')
    await waitFor(() => expect(auditLogService.getAdminAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ action: 'ACTIVATE_BRANCH' })))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc đối tượng' }), 'BRANCH')
    await waitFor(() => expect(auditLogService.getAdminAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'ACTIVATE_BRANCH', entityType: 'BRANCH' })))
  })

  it('TC-FE-UI-AUDIT-03: Audit Log hien thi loi API', async () => {
    auditLogService.getAdminAuditLogs.mockRejectedValueOnce(new Error('Loi ket noi'))
    render(<AdminAuditLogTable />)
    expect(await screen.findByText('Loi ket noi')).toBeInTheDocument()
  })
})
