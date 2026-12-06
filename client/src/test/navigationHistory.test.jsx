import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Header from '../components/layout/Header'
import { buildRouteUrl, parseRouteFromSearch, sanitizeRoute } from '../utils/navigationHistory'

afterEach(() => {
  cleanup()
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

  it('preserves the Manager route through URL parsing and building', () => {
    const route = parseRouteFromSearch('?tab=manager-staff')
    expect(route.tab).toBe('manager-staff')
    expect(buildRouteUrl(route, '/')).toBe('/?tab=manager-staff')
  })

  it('shows the staff navigation only for Managers and navigates to the staff page', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    const { rerender } = render(
      <Header activeTab="books" navigateTo={navigateTo} user={{ role: 'Customer' }} />
    )
    expect(screen.queryByRole('button', { name: 'Nhân viên' })).not.toBeInTheDocument()

    rerender(
      <Header
        activeTab="books"
        navigateTo={navigateTo}
        user={{ role: 'Manager' }}
        isManager
      />
    )
    await user.click(screen.getByRole('button', { name: 'Nhân viên' }))
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'manager-staff' })
  })
})
