import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import Header from '../components/layout/Header'
import store from '../store'
import { buildRouteUrl, parseRouteFromSearch, sanitizeRoute } from '../utils/navigationHistory'

const withStore = (ui) => <Provider store={store}>{ui}</Provider>

afterEach(() => {
  cleanup()
})

describe('Employee order navigation', () => {
  it('allows only Employees to open branch order management', () => {
    expect(sanitizeRoute({ tab: 'employee-orders' }, { isEmployee: true, hasUser: true })).toEqual({
      tab: 'employee-orders', bookId: null, adminTab: 'overview',
    })
    expect(sanitizeRoute({ tab: 'employee-orders' }, { hasUser: true })).toEqual({
      tab: 'account', bookId: null, adminTab: 'overview',
    })
  })

  it('shows the employee order navigation only for Employees', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    const { rerender } = render(withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Customer' }} />))
    expect(screen.queryByRole('button', { name: 'Đơn chi nhánh' })).not.toBeInTheDocument()
    rerender(withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Employee' }} isEmployee />))
    await user.click(screen.getByRole('button', { name: 'Đơn chi nhánh' }))
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'employee-orders' })
  })
})

describe('Manager staff navigation', () => {
  it('allows the Manager route and redirects other roles away from it', () => {
    const managerRoute = { tab: 'manager-staff' }
    expect(sanitizeRoute(managerRoute, { isManager: true, hasUser: true })).toEqual({
      tab: 'manager-staff',
      bookId: null,
      adminTab: 'overview',
    })
    expect(sanitizeRoute(managerRoute, { hasUser: true })).toEqual({
      tab: 'account',
      bookId: null,
      adminTab: 'overview',
    })
    expect(sanitizeRoute(managerRoute, { hasAdminRole: true, hasUser: true })).toEqual({
      tab: 'account',
      bookId: null,
      adminTab: 'overview',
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
        tab: 'books',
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

  it('preserves the Manager route through URL parsing and building', () => {
    const route = parseRouteFromSearch('?tab=manager-staff')
    expect(route.tab).toBe('manager-staff')
    expect(buildRouteUrl(route, '/')).toBe('/?tab=manager-staff')
  })

  it('shows the staff navigation only for Managers and navigates to the staff page', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    const { rerender } = render(
      withStore(<Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Customer' }} />)
    )
    expect(screen.queryByRole('button', { name: 'Nhân viên' })).not.toBeInTheDocument()

    rerender(
      withStore(
        <Header
          activeTab="books"
          navigateTo={navigateTo}
          user={{ role: 'Manager' }}
          isManager
        />
      )
    )
    await user.click(screen.getByRole('button', { name: 'Nhân viên' }))
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'manager-staff' })
  })
})
