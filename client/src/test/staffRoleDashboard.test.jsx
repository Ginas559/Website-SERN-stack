import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminDashboard from '../components/AdminDashboard'
import branchService from '../services/branchService'
import orderService from '../services/orderService'
import userService from '../services/userService'

vi.mock('../services/branchService', () => ({
  default: {
    getAdminBranches: vi.fn(),
    getPublicBranches: vi.fn().mockResolvedValue({ data: [] }),
  },
}))

vi.mock('../services/orderService', () => ({
  default: {
    getAdminOrders: vi.fn(),
    getEmployeeOrders: vi.fn().mockResolvedValue({ data: { orders: [], totalPages: 1 } }),
  },
}))

vi.mock('../services/userService', () => ({
  default: {
    getAdminUsers: vi.fn(),
    getManagerStaff: vi.fn().mockResolvedValue({ users: [], total: 0, page: 1, limit: 10, totalPages: 1 }),
  },
}))

vi.mock('../services/chatService', () => ({
  default: {
    getConversations: vi.fn().mockResolvedValue({ items: [], hasMore: false }),
    getBranchManagers: vi.fn().mockResolvedValue({ items: [] }),
    getChatAdmins: vi.fn().mockResolvedValue({ items: [] }),
    getMessages: vi.fn(),
    markRead: vi.fn(),
  },
  createClientMessageId: vi.fn(() => 'client-msg-1'),
}))

vi.mock('../services/chatSocket', () => {
  const socket = {
    connected: false,
    active: false,
    on: vi.fn(() => socket),
    off: vi.fn(() => socket),
    connect: vi.fn(() => socket),
    disconnect: vi.fn(() => socket),
  }
  return {
    CHAT_EVENTS: {
      join: 'chat:join',
      leave: 'chat:leave',
      sendMessage: 'chat:send-message',
      message: 'chat:message',
      markRead: 'chat:mark-read',
      readUpdated: 'chat:read-updated',
    },
    acquireChatSocket: vi.fn(() => ({ socket, release: vi.fn() })),
    emitChatEvent: vi.fn(),
    isChatSocketTransportError: (error) => error?.kind === 'transport',
  }
})

const ADMIN_ONLY_TABS = [
  'Tổng quan',
  'Quản lý Ấn phẩm Sách',
  'Quản lý Thể loại Sách',
  'Quản lý Đơn hàng',
  'Quản lý Khuyến mãi',
  'Quản lý Người dùng',
  'Chi nhánh & tồn kho',
  'Quản lý Đánh giá & Bình luận',
  'Nhật ký quản trị',
]

function getNav() {
  return screen.getByRole('navigation', { name: 'Điều hướng quản trị' })
}

function expectNoAdminApiCalls() {
  expect(branchService.getAdminBranches).not.toHaveBeenCalled()
  expect(orderService.getAdminOrders).not.toHaveBeenCalled()
  expect(userService.getAdminUsers).not.toHaveBeenCalled()
}

beforeEach(() => {
  branchService.getAdminBranches.mockReset()
  orderService.getAdminOrders.mockReset()
  userService.getAdminUsers.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('Employee role reuses the Admin dashboard shell', () => {
  it('renders only the orders and chat tabs without calling any admin API', async () => {
    render(
      <AdminDashboard
        userRole="Employee"
        currentUser={{ id: 'employee-1', role: 'Employee', full_name: 'Nhân viên A' }}
        navigateTo={vi.fn()}
      />
    )

    expect(document.querySelector('.admin-layout')).toBeInTheDocument()
    expect(within(getNav()).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Đơn hàng chi nhánh',
      'Chat tư vấn',
    ])
    for (const adminTab of ADMIN_ONLY_TABS) {
      expect(screen.queryByText(adminTab)).not.toBeInTheDocument()
    }
    expect(screen.getAllByText('Vận hành chi nhánh').length).toBeGreaterThan(0)
    expect(document.querySelector('.admin-title').textContent).toBe('Đơn hàng chi nhánh')
    expect(document.querySelector('.staff-workspace-title')).not.toBeInTheDocument()
    expect(screen.getByText('Tổng trên trang')).toBeInTheDocument()

    await waitFor(() => expect(orderService.getEmployeeOrders).toHaveBeenCalledTimes(1))
    expectNoAdminApiCalls()
  })

  it('switches to the shared ChatWorkspace from the sidebar chat tab', async () => {
    const user = userEvent.setup()
    render(
      <AdminDashboard
        userRole="Employee"
        currentUser={{ id: 'employee-1', role: 'Employee', full_name: 'Nhân viên A' }}
        navigateTo={vi.fn()}
      />
    )

    await waitFor(() => expect(orderService.getEmployeeOrders).toHaveBeenCalledTimes(1))
    await user.click(within(getNav()).getByRole('button', { name: 'Chat tư vấn' }))

    await waitFor(() => expect(document.querySelector('.customer-chat-page')).toBeInTheDocument())
    expect(within(getNav()).getByRole('button', { name: 'Chat tư vấn' })).toHaveClass('active')
    expectNoAdminApiCalls()
  })
})

describe('Manager role reuses the Admin dashboard shell', () => {
  it('renders only the staff and chat tabs without calling any admin API', async () => {
    render(
      <AdminDashboard
        userRole="Manager"
        currentUser={{ id: 'manager-1', role: 'Manager', full_name: 'Trưởng nhóm A' }}
        navigateTo={vi.fn()}
      />
    )

    expect(document.querySelector('.admin-layout')).toBeInTheDocument()
    expect(within(getNav()).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Nhân viên chi nhánh',
      'Chat nội bộ',
    ])
    for (const adminTab of ADMIN_ONLY_TABS) {
      expect(screen.queryByText(adminTab)).not.toBeInTheDocument()
    }
    expect(screen.getByText('Quản lý chi nhánh')).toBeInTheDocument()
    expect(document.querySelector('.admin-title').textContent).toBe('Nhân viên chi nhánh')
    expect(document.querySelector('.staff-workspace-title')).not.toBeInTheDocument()
    expect(screen.getByText('Tổng số')).toBeInTheDocument()

    await waitFor(() => expect(userService.getManagerStaff).toHaveBeenCalledTimes(1))
    expect(userService.getManagerStaff).toHaveBeenCalledWith({ page: 1, limit: 10, search: '' })
    expectNoAdminApiCalls()
  })

  it('switches to the shared ChatWorkspace from the sidebar chat tab', async () => {
    const user = userEvent.setup()
    render(
      <AdminDashboard
        userRole="Manager"
        currentUser={{ id: 'manager-1', role: 'Manager', full_name: 'Trưởng nhóm A' }}
        navigateTo={vi.fn()}
      />
    )

    await waitFor(() => expect(userService.getManagerStaff).toHaveBeenCalled())
    await user.click(within(getNav()).getByRole('button', { name: 'Chat nội bộ' }))

    await waitFor(() => expect(document.querySelector('.customer-chat-page')).toBeInTheDocument())
    expect(within(getNav()).getByRole('button', { name: 'Chat nội bộ' })).toHaveClass('active')
    expectNoAdminApiCalls()
  })
})
