import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { configureStore } from '@reduxjs/toolkit'
import { Provider } from 'react-redux'
import NotificationBell from '../components/NotificationBell'
import notificationReducer, { fetchNotifications } from '../store/slices/notificationSlice'

const { getNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead } = vi.hoisted(() => ({
  getNotifications: vi.fn(),
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))

vi.mock('../services/notificationService', () => ({
  getNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
}))

const recentDate = new Date(Date.now() - 5 * 60 * 1000).toISOString()

function orderItem(id, overrides = {}) {
  return {
    id,
    type: 'ORDER_STATUS_UPDATED',
    category: 'ORDER',
    title: `Đơn hàng #10${id} Đã xác nhận`,
    body: `Đơn hàng #10${id} của bạn đã chuyển sang trạng thái Đã xác nhận.`,
    metadata: { orderId: `10${id}`, status: 'Confirmed', route: { tab: 'orders' } },
    isRead: false,
    readAt: null,
    createdAt: recentDate,
    ...overrides,
  }
}

function chatItem(id, overrides = {}) {
  return {
    id,
    type: 'CHAT_MESSAGE',
    category: 'CHAT',
    title: 'Tin nhắn mới từ Tư vấn viên',
    body: 'Dạ shop đã nhận đơn của mình nhé.',
    metadata: { conversationId: 'conv-1', messageId: 'msg-1', route: { tab: 'chat' } },
    isRead: false,
    readAt: null,
    createdAt: recentDate,
    ...overrides,
  }
}

async function setup({ user = { role: 'Customer' }, items = [orderItem(1)], counts = {} } = {}) {
  getNotifications.mockResolvedValue({
    notifications: items,
    unreadCount: counts.unreadCount ?? items.filter((item) => !item.isRead).length,
    total: counts.total ?? items.length,
    page: counts.page ?? 1,
    limit: 10,
    totalPages: counts.totalPages ?? 1,
  })

  const store = configureStore({ reducer: { notifications: notificationReducer } })
  await store.dispatch(fetchNotifications({ page: 1, limit: 10 }))
  getNotifications.mockClear()

  const navigateTo = vi.fn()
  render(
    <Provider store={store}>
      <NotificationBell user={user} navigateTo={navigateTo} />
    </Provider>
  )
  return { store, navigateTo }
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('Client UI: NotificationBell visibility', () => {
  it('renders nothing for a guest and for a Shipper', () => {
    render(
      <Provider store={configureStore({ reducer: { notifications: notificationReducer } })}>
        <NotificationBell user={null} navigateTo={vi.fn()} />
      </Provider>
    )
    expect(screen.queryByRole('button', { name: 'Thông báo' })).not.toBeInTheDocument()
    cleanup()

    render(
      <Provider store={configureStore({ reducer: { notifications: notificationReducer } })}>
        <NotificationBell user={{ role: 'Shipper' }} navigateTo={vi.fn()} />
      </Provider>
    )
    expect(screen.queryByRole('button', { name: 'Thông báo' })).not.toBeInTheDocument()
  })

  it.each(['Customer', 'Employee', 'Manager', 'Admin'])('shows the bell with a badge for %s', async (role) => {
    const { store } = await setup({ user: { role }, items: [orderItem(1), orderItem(2)] })
    const bell = screen.getByRole('button', { name: 'Thông báo' })

    expect(bell).toBeInTheDocument()
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    expect(store.getState().notifications.unreadCount).toBe(2)
    expect(bell).toHaveTextContent('2')
  })

  it('caps the badge at 99+ and hides it when there is nothing unread', async () => {
    await setup({
      items: [orderItem(1, { isRead: true })],
      counts: { unreadCount: 120, total: 120 },
    })
    expect(screen.getByRole('button', { name: 'Thông báo' })).toHaveTextContent('99+')
    cleanup()

    await setup({ items: [orderItem(1, { isRead: true })], counts: { unreadCount: 0, total: 1 } })
    expect(screen.getByRole('button', { name: 'Thông báo' }).textContent).toBe('')
  })
})

describe('Client UI: NotificationBell popover', () => {
  it('loads the first page on open and lists notifications with tags and footer', async () => {
    const user = userEvent.setup()
    await setup({
      items: [
        orderItem(1, { metadata: { status: 'Shipping', route: { tab: 'orders' } } }),
        chatItem(2),
      ],
      counts: { total: 2 },
    })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))

    expect(getNotifications).toHaveBeenCalledTimes(1)
    expect(getNotifications).toHaveBeenCalledWith({ page: 1, limit: 10 })
    expect(screen.getByRole('button', { name: 'Thông báo' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Đơn hàng #101 Đã xác nhận')).toBeInTheDocument()
    expect(screen.getByText('Dạ shop đã nhận đơn của mình nhé.')).toBeInTheDocument()
    expect(screen.getByText('Tin nhắn mới từ Tư vấn viên')).toBeInTheDocument()
    expect(screen.getAllByText('5 phút trước')).toHaveLength(2)
    expect(screen.getAllByText('Đơn hàng')).toHaveLength(1)
    expect(screen.getAllByText('Tin nhắn')).toHaveLength(1)
    expect(screen.getByText('Lịch sử 2 thông báo')).toBeInTheDocument()
  })

  it('shows the empty state when there is no notification', async () => {
    const user = userEvent.setup()
    await setup({ items: [], counts: { unreadCount: 0, total: 0 } })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))

    expect(await screen.findByText('Chưa có thông báo nào.')).toBeInTheDocument()
    expect(screen.getByText('Lịch sử 0 thông báo')).toBeInTheDocument()
  })

  it('refetches page one from the refresh button', async () => {
    const user = userEvent.setup()
    await setup()

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await waitFor(() => expect(getNotifications).toHaveBeenCalledTimes(1))

    await user.click(screen.getByRole('button', { name: 'Làm mới thông báo' }))
    await waitFor(() => expect(getNotifications).toHaveBeenCalledTimes(2))
    expect(getNotifications).toHaveBeenLastCalledWith({ page: 1, limit: 10 })
  })

  it('marks everything read and clears the badge', async () => {
    const user = userEvent.setup()
    markAllNotificationsRead.mockResolvedValue({ updatedCount: 1, unreadCount: 0 })
    const { store } = await setup({ items: [orderItem(1)] })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await user.click(screen.getByRole('button', { name: 'Đọc tất cả' }))

    await waitFor(() => expect(markAllNotificationsRead).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(store.getState().notifications.items[0].isRead).toBe(true))
    expect(screen.getByRole('button', { name: 'Thông báo' }).textContent).toBe('')
    expect(screen.queryByRole('button', { name: 'Đọc tất cả' })).not.toBeInTheDocument()
  })

  it('marks the item read, navigates to its route and closes the popover', async () => {
    const user = userEvent.setup()
    markNotificationRead.mockResolvedValue({
      notification: orderItem(1, { isRead: true }),
      unreadCount: 1,
    })
    const { store, navigateTo } = await setup({ items: [orderItem(1), chatItem(2, { isRead: true })] })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await user.click(screen.getByRole('button', { name: /Đơn hàng #101/ }))

    expect(markNotificationRead).toHaveBeenCalledWith(1)
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'orders' })
    expect(store.getState().notifications.items[0].isRead).toBe(true)
    expect(screen.queryByText('Đơn hàng #101 Đã xác nhận')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await user.click(screen.getByRole('button', { name: /Tin nhắn mới từ/ }))
    expect(markNotificationRead).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenLastCalledWith({ tab: 'chat' }, { viewOptions: { conversationId: 'conv-1' } })
  })

  it('falls back to the chat tab when the notification carries no route', async () => {
    const user = userEvent.setup()
    markNotificationRead.mockResolvedValue({ notification: chatItem(9, { isRead: true }), unreadCount: 0 })
    const { navigateTo } = await setup({ items: [chatItem(9, { metadata: null })] })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await user.click(screen.getByRole('button', { name: /Tin nhắn mới từ/ }))

    expect(navigateTo).toHaveBeenCalledWith({ tab: 'chat' })
  })

  it('appends the next page from the footer button', async () => {
    const user = userEvent.setup()
    await setup({ items: [orderItem(1)], counts: { total: 3, page: 1, totalPages: 3 } })

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    await user.click(screen.getByRole('button', { name: 'Xem thêm' }))

    await waitFor(() => expect(getNotifications).toHaveBeenCalledTimes(2))
    expect(getNotifications).toHaveBeenLastCalledWith({ page: 2, limit: 10 })
  })

  it('closes on Escape and on a click outside the popover', async () => {
    const user = userEvent.setup()
    await setup()

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    expect(screen.getByText('Đơn hàng #101 Đã xác nhận')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByText('Đơn hàng #101 Đã xác nhận')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Thông báo' }))
    expect(screen.getByText('Đơn hàng #101 Đã xác nhận')).toBeInTheDocument()

    fireEvent.mouseDown(document.body)
    await waitFor(() => expect(screen.queryByText('Đơn hàng #101 Đã xác nhận')).not.toBeInTheDocument())
  })
})
