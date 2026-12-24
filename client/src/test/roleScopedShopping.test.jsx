import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import Header from '../components/layout/Header'
import BookCard from '../components/BookCard'
import BookDetail from '../components/BookDetail'
import store from '../store'
import { canUseShoppingFeatures, sanitizeRoute } from '../utils/navigationHistory'

vi.mock('../components/BookReviews', () => ({ default: () => null }))
vi.mock('../components/BookShippingInfo', () => ({ default: () => null }))

const ADMIN_FLAGS = { hasAdminRole: true, hasUser: true }
const MANAGER_FLAGS = { isManager: true, hasUser: true }
const EMPLOYEE_FLAGS = { isEmployee: true, hasUser: true }
const SHIPPER_FLAGS = { isShipper: true, hasUser: true }

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

describe('KAN-203 shopping permission helper', () => {
  it('only Guest and Customer may use shopping features', () => {
    expect(canUseShoppingFeatures(null)).toBe(true)
    expect(canUseShoppingFeatures({ role: 'Customer' })).toBe(true)
    for (const role of ['Employee', 'Manager', 'Admin', 'Shipper']) {
      expect(canUseShoppingFeatures({ role })).toBe(false)
    }
  })
})

describe('KAN-203 shopping route gating', () => {
  const staffShoppingTabs = ['cart', 'wishlist', 'orders', 'checkout']

  it('keeps Guest and Customer shopping behavior unchanged', () => {
    for (const tab of ['books', 'cart', 'wishlist']) {
      expect(sanitizeRoute({ tab }, {}).tab).toBe(tab)
      expect(sanitizeRoute({ tab }, { hasUser: true, isCustomer: true }).tab).toBe(tab)
    }
    expect(sanitizeRoute({ tab: 'checkout' }, { hasUser: true, isCustomer: true, hasCheckoutItems: true }).tab).toBe('checkout')
    expect(sanitizeRoute({ tab: 'orders' }, { hasUser: true, isCustomer: true }).tab).toBe('orders')
    expect(sanitizeRoute({ tab: 'orders' }, {})).toEqual({ tab: 'account', bookId: null, adminTab: 'overview' })
  })

  it('redirects internal staff shopping tabs to the admin dashboard role default', () => {
    for (const [flags, defaultTab] of [[ADMIN_FLAGS, 'overview'], [MANAGER_FLAGS, 'overview'], [EMPLOYEE_FLAGS, 'orders']]) {
      for (const tab of staffShoppingTabs) {
        expect(sanitizeRoute({ tab }, flags)).toEqual({ tab: 'admin', bookId: null, adminTab: defaultTab })
      }
    }
  })

  it('restricts Đơn mua to signed-in Customer only', () => {
    expect(sanitizeRoute({ tab: 'orders' }, { hasUser: true })).toEqual({ tab: 'account', bookId: null, adminTab: 'overview' })
    expect(sanitizeRoute({ tab: 'orders' }, { hasUser: true, isCustomer: true }).tab).toBe('orders')
    expect(sanitizeRoute({ tab: 'orders' }, SHIPPER_FLAGS)).toEqual({ tab: 'shipper', bookId: null, adminTab: 'overview' })
  })

  it('locks Shipper to the shipper and account tabs', () => {
    for (const tab of ['books', 'community', 'cart', 'wishlist', 'checkout', 'chat', 'admin', 'manager-staff', 'employee-orders']) {
      expect(sanitizeRoute({ tab }, SHIPPER_FLAGS)).toEqual({ tab: 'shipper', bookId: null, adminTab: 'overview' })
    }
    expect(sanitizeRoute({ tab: 'shipper' }, SHIPPER_FLAGS).tab).toBe('shipper')
    expect(sanitizeRoute({ tab: 'account' }, SHIPPER_FLAGS).tab).toBe('account')
  })
})

describe('KAN-203 header pills per role', () => {
  const SHOPPING_HIDDEN = [/^Giỏ hàng/, /^Yêu thích/, 'Đơn mua']
  const renderHeader = (props) => render(
    <Provider store={store}>
      <Header activeTab="books" navigateTo={vi.fn()} {...props} />
    </Provider>
  )

  it('shows cart + wishlist to Guest and Customer; Đơn mua only for Customer', () => {
    const { unmount } = renderHeader()
    for (const label of ['Cửa hàng sách', 'Cộng đồng', /^Giỏ hàng/, /^Yêu thích/]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Đơn mua' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeInTheDocument()
    unmount()

    renderHeader({ user: { role: 'Customer' } })
    for (const label of [/^Giỏ hàng/, /^Yêu thích/, 'Đơn mua', 'Chat']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Quản trị' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Giao hàng' })).not.toBeInTheDocument()
  })

  it('hides all shopping pills from Admin, Manager and Employee', () => {
    for (const props of [
      { user: { role: 'Admin' }, hasAdminRole: true },
      { user: { role: 'Manager' }, isManager: true },
      { user: { role: 'Employee' }, isEmployee: true },
    ]) {
      const { unmount } = renderHeader(props)
      for (const label of SHOPPING_HIDDEN) {
        expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
      }
      expect(screen.getByRole('button', { name: 'Cửa hàng sách' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cộng đồng' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Quản trị' })).toBeInTheDocument()
      unmount()
    }
  })

  it('shows Shipper only Giao hàng and Tài khoản, hides search bar', () => {
    renderHeader({ user: { role: 'Shipper' }, isShipper: true })
    expect(screen.getByRole('button', { name: 'Giao hàng' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tài khoản' })).toBeInTheDocument()
    for (const label of ['Cửa hàng sách', 'Cộng đồng', /^Giỏ hàng/, /^Yêu thích/, 'Đơn mua', 'Chat', 'Quản trị']) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
    }
    expect(screen.queryByPlaceholderText('Tìm kiếm sách, tác giả, thể loại...')).not.toBeInTheDocument()
  })
})

describe('KAN-203 book pages in view-only mode (canShop=false)', () => {
  const book = {
    id: 7,
    title: 'Dế Mèn phiêu lưu ký',
    author: 'Tô Hoài',
    price: 50000,
    quantity: 3,
    categories: [],
    relatedBooks: [],
  }

  it('hides the favorite heart on BookCard when canShop is false', () => {
    const { unmount } = render(<Provider store={store}><BookCard book={book} onSelectBook={vi.fn()} /></Provider>)
    expect(screen.getByRole('button', { name: 'Thêm vào yêu thích' })).toBeInTheDocument()
    unmount()

    render(<Provider store={store}><BookCard book={book} canShop={false} onSelectBook={vi.fn()} /></Provider>)
    expect(screen.queryByRole('button', { name: 'Thêm vào yêu thích' })).not.toBeInTheDocument()
    expect(screen.getByText('Dế Mèn phiêu lưu ký')).toBeInTheDocument()
  })

  it('hides add-to-cart, buy-now and favorite actions on BookDetail when canShop is false', () => {
    const { unmount } = render(<Provider store={store}><BookDetail book={book} /></Provider>)
    expect(screen.getByRole('button', { name: /Thêm vào giỏ hàng/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mua ngay' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Thêm vào yêu thích' })).toBeInTheDocument()
    unmount()

    render(<Provider store={store}><BookDetail book={book} canShop={false} /></Provider>)
    expect(screen.queryByRole('button', { name: /Thêm vào giỏ hàng/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mua ngay' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Thêm vào yêu thích' })).not.toBeInTheDocument()
    expect(screen.getByText('Dế Mèn phiêu lưu ký')).toBeInTheDocument()
  })
})
