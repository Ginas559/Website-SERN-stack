import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import Header from '../components/layout/Header'
import store from '../store'
import { ALLOWED_ADMIN_TABS_BY_ROLE, buildRouteUrl, parseRouteFromSearch, sanitizeRoute } from '../utils/navigationHistory'

const withStore = (ui) => <Provider store={store}>{ui}</Provider>

afterEach(() => {
  cleanup()
})

describe('KAN-203 shared admin route scoping', () => {
  it('exposes the per-role admin tab matrix with role defaults', () => {
    expect(ALLOWED_ADMIN_TABS_BY_ROLE.Admin).toEqual([
      'overview', 'books', 'categories', 'orders', 'promotions', 'users', 'branches', 'reviews', 'audit-logs',
    ])
    expect(ALLOWED_ADMIN_TABS_BY_ROLE.Manager).toEqual(['overview', 'orders', 'users', 'branches'])
    expect(ALLOWED_ADMIN_TABS_BY_ROLE.Employee).toEqual(['orders', 'branches'])
  })

  it('lets Admin, Manager and Employee open the admin dashboard but not other roles', () => {
    expect(sanitizeRoute({ tab: 'admin' }, { hasAdminRole: true, hasUser: true })).toEqual({
      tab: 'admin', bookId: null, adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'admin' }, { isManager: true, hasUser: true })).toEqual({
      tab: 'admin', bookId: null, adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'admin' }, { isEmployee: true, hasUser: true })).toEqual({
      tab: 'admin', bookId: null, adminTab: 'orders',
    })
    expect(sanitizeRoute({ tab: 'admin' }, { isShipper: true, hasUser: true })).toEqual({
      tab: 'shipper', bookId: null, adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'admin' }, { hasUser: true })).toEqual({
      tab: 'home', bookId: null, adminTab: 'overview',
    })
  })

  it('clamps adminTab to the role matrix and each role default', () => {
    expect(sanitizeRoute({ tab: 'admin', adminTab: 'books' }, { isManager: true, hasUser: true }).adminTab).toBe('overview')
    expect(sanitizeRoute({ tab: 'admin', adminTab: 'audit-logs' }, { isManager: true, hasUser: true }).adminTab).toBe('overview')
    expect(sanitizeRoute({ tab: 'admin', adminTab: 'users' }, { isEmployee: true, hasUser: true }).adminTab).toBe('orders')
    expect(sanitizeRoute({ tab: 'admin', adminTab: 'reviews' }, { hasAdminRole: true, hasUser: true }).adminTab).toBe('reviews')
    expect(sanitizeRoute({ tab: 'admin', adminTab: 'bogus' }, { hasAdminRole: true, hasUser: true }).adminTab).toBe('overview')
  })

  it('maps legacy manager-staff route into the shared admin dashboard', () => {
    expect(sanitizeRoute({ tab: 'manager-staff' }, { isManager: true, hasUser: true })).toEqual({
      tab: 'admin',
      bookId: null,
      adminTab: 'users',
    })
    expect(sanitizeRoute({ tab: 'manager-staff' }, { hasUser: true })).toEqual({
      tab: 'account',
      bookId: null,
      adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'manager-staff' }, { hasAdminRole: true, hasUser: true })).toEqual({
      tab: 'account',
      bookId: null,
      adminTab: 'overview',
    })
  })

  it('maps legacy employee-orders route into the shared admin dashboard', () => {
    expect(sanitizeRoute({ tab: 'employee-orders' }, { isEmployee: true, hasUser: true })).toEqual({
      tab: 'admin', bookId: null, adminTab: 'orders',
    })
    expect(sanitizeRoute({ tab: 'employee-orders' }, { hasUser: true })).toEqual({
      tab: 'account', bookId: null, adminTab: 'overview',
    })
  })

  it('defaults the root and invalid tabs to home while preserving explicit books routes', () => {
    expect(parseRouteFromSearch('')).toEqual({ tab: 'home', bookId: null, adminTab: 'overview' })
    expect(parseRouteFromSearch('?tab=unknown').tab).toBe('home')
    expect(sanitizeRoute({ tab: 'invalid' })).toEqual({ tab: 'home', bookId: null, adminTab: 'overview' })
    expect(buildRouteUrl({ tab: 'home' }, '/')).toBe('/')
    expect(buildRouteUrl({ tab: 'books', bookId: null }, '/')).toBe('/?tab=books')
  })

  it('preserves the legacy routes through URL parsing and building', () => {
    const route = parseRouteFromSearch('?tab=manager-staff')
    expect(route.tab).toBe('manager-staff')
    expect(buildRouteUrl(route, '/')).toBe('/?tab=manager-staff')
    const adminRoute = parseRouteFromSearch('?tab=admin&adminTab=branches')
    expect(adminRoute).toEqual({ tab: 'admin', bookId: null, adminTab: 'branches' })
    expect(buildRouteUrl(adminRoute, '/')).toBe('/?tab=admin&adminTab=branches')
  })

  it('shows a single Quản trị pill for Admin, Manager and Employee only', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    const { rerender } = render(withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Customer' }} />))
    expect(screen.queryByRole('button', { name: 'Quản trị' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Đơn chi nhánh' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nhân viên' })).not.toBeInTheDocument()

    for (const flags of [
      { user: { role: 'Admin' }, hasAdminRole: true },
      { user: { role: 'Manager' }, isManager: true },
      { user: { role: 'Employee' }, isEmployee: true },
    ]) {
      rerender(withStore(<Header activeTab="books" navigateTo={navigateTo} {...flags} />))
      expect(screen.getAllByRole('button', { name: 'Quản trị' })).toHaveLength(1)
      await user.click(screen.getByRole('button', { name: 'Quản trị' }))
    }
    expect(navigateTo).toHaveBeenCalledTimes(3)
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'admin' })
  })

  it('marks the Quản trị pill active when the admin tab is open', () => {
    render(withStore(<Header activeTab="admin" navigateTo={vi.fn()} user={{ role: 'Manager' }} isManager />))
    expect(screen.getByRole('button', { name: 'Quản trị' })).toHaveClass('active')
  })
})

describe('Chat navigation', () => {
  it('allows Customer, Employee, Manager, and Admin to open the chat route', () => {
    expect(sanitizeRoute({ tab: 'chat' }, { isCustomer: true, hasUser: true })).toEqual({
      tab: 'chat',
      bookId: null,
      adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'chat' }, { isEmployee: true, hasUser: true }).tab).toBe('chat')
    expect(sanitizeRoute({ tab: 'chat' }, { isManager: true, hasUser: true }).tab).toBe('chat')
    expect(sanitizeRoute({ tab: 'chat' }, { hasAdminRole: true, hasUser: true }).tab).toBe('chat')
    expect(sanitizeRoute({ tab: 'chat' }, { hasUser: true })).toEqual({
      tab: 'account',
      bookId: null,
      adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'chat' })).toEqual({
      tab: 'home',
      bookId: null,
      adminTab: 'overview',
    })
  })

  it('shows the Chat entry only to a supported signed-in role', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    const { rerender } = render(withStore(<Header activeTab="books" navigateTo={navigateTo} />))

    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeInTheDocument()
    rerender(withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Shipper' }} isShipper />))
    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeInTheDocument()

    for (const role of ['Customer', 'Employee', 'Manager', 'Admin']) {
      rerender(withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role }} />))
      await user.click(screen.getByRole('button', { name: 'Chat' }))
    }
    expect(navigateTo).toHaveBeenCalledTimes(4)
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'chat' })
  })
})
