import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
import CustomerChatPage from '../components/CustomerChatPage'
import ChatWorkspace from '../components/ChatWorkspace'
import userService from '../services/userService'

vi.mock('../services/branchService', () => ({
  default: { getPublicBranches: vi.fn() },
}))

vi.mock('../services/chatService', () => ({
  default: {
    openBranchConversation: vi.fn(),
    openDirectConversation: vi.fn(),
    getBranchManagers: vi.fn(),
    getChatAdmins: vi.fn(),
    getConversations: vi.fn(),
    getMessages: vi.fn(),
    markRead: vi.fn(),
    sendMessage: vi.fn(),
  },
  createClientMessageId: vi.fn(),
}))

vi.mock('../services/userService', () => ({
  default: {
    getManagerStaff: vi.fn(),
    getAdminUsers: vi.fn(),
  },
}))

const activeBranch = { id: 7, name: 'Chi nhánh Quận 1', code: 'CN01', is_active: 1, isDelete: 0 }
const conversation = {
  id: 12,
  conversationType: 'CUSTOMER_BRANCH',
  branchId: 7,
  branchName: activeBranch.name,
  branchCode: activeBranch.code,
}
const employeeMessage = {
  id: 24,
  senderId: 'employee-1',
  senderName: 'Nhân viên A',
  senderRole: 'Employee',
  content: 'Chào bạn, tôi có thể hỗ trợ gì?',
  createdAt: '2026-06-10T09:00:00.000Z',
}

function renderChat() {
  return render(<CustomerChatPage currentUser={{ id: 'customer-1', role: 'Customer' }} />)
}

beforeEach(() => {
  branchService.getPublicBranches.mockResolvedValue({ status: 'success', data: [activeBranch] })
  chatService.getConversations.mockResolvedValue({ items: [], page: 1, limit: 30, hasMore: false })
  chatService.getMessages.mockResolvedValue({ messages: [], nextBeforeId: null, hasMore: false })
  chatService.markRead.mockResolvedValue({ conversationId: conversation.id, lastReadAt: '2026-06-10T09:00:00.000Z' })
  chatService.openBranchConversation.mockResolvedValue({ conversation, created: true })
  chatService.getBranchManagers.mockResolvedValue({ items: [] })
  chatService.getChatAdmins.mockResolvedValue({ items: [] })
  chatService.openDirectConversation.mockResolvedValue({
    conversation: { id: 21, conversationType: 'EMPLOYEE_MANAGER' },
    created: true,
  })
  userService.getManagerStaff.mockResolvedValue({ users: [] })
  userService.getAdminUsers.mockResolvedValue({ users: [] })
  chatService.sendMessage.mockResolvedValue({
    message: { id: 25, senderId: 'customer-1', content: 'Tư vấn giúp tôi', createdAt: '2026-06-10T09:01:00.000Z' },
    created: true,
  })
  createClientMessageId.mockReturnValue('5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2')
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('CustomerChatPage', () => {
  it('opens a branch conversation, loads history, and marks it read', async () => {
    const user = userEvent.setup()
    renderChat()

    await user.selectOptions(await screen.findByLabelText('Bắt đầu với chi nhánh'), '7')
    await user.click(screen.getByRole('button', { name: 'Bắt đầu tư vấn' }))

    await screen.findByRole('heading', { name: activeBranch.name })
    await waitFor(() => {
      expect(chatService.openBranchConversation).toHaveBeenCalledWith(7)
      expect(chatService.getMessages).toHaveBeenCalledWith(12, { beforeId: null, limit: 30 })
      expect(chatService.markRead).toHaveBeenCalledWith(12)
    })
  })

  it('loads prior messages and paginates older history with beforeId', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [conversation], page: 1, limit: 30, hasMore: false,
    })
    chatService.getMessages
      .mockResolvedValueOnce({
        messages: [{ ...employeeMessage, id: 24 }],
        nextBeforeId: 24,
        hasMore: true,
      })
      .mockResolvedValueOnce({
        messages: [{ ...employeeMessage, id: 10, content: 'Tin nhắn cũ hơn' }],
        nextBeforeId: 10,
        hasMore: false,
      })
    renderChat()

    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
    expect(await screen.findByText(employeeMessage.content)).toBeInTheDocument()
    expect(screen.getByText('Nhân viên tư vấn')).toBeInTheDocument()
    expect(screen.queryByText('Nhân viên A')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tải tin nhắn cũ hơn' }))

    expect(await screen.findByText('Tin nhắn cũ hơn')).toBeInTheDocument()
    expect(chatService.getMessages).toHaveBeenLastCalledWith(12, { beforeId: 24, limit: 30 })
    expect(screen.getByText(employeeMessage.content)).toBeInTheDocument()
  })

  it('keeps the visible history when refreshing messages fails', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [conversation], page: 1, limit: 30, hasMore: false,
    })
    chatService.getMessages
      .mockResolvedValueOnce({
        messages: [employeeMessage], nextBeforeId: employeeMessage.id, hasMore: false,
      })
      .mockRejectedValueOnce(new Error('Network unavailable'))
    renderChat()

    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
    expect(await screen.findByText(employeeMessage.content)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Làm mới tin nhắn' }))

    expect(await screen.findByText('Network unavailable')).toBeInTheDocument()
    expect(screen.getByText(employeeMessage.content)).toBeInTheDocument()
  })

  it('retries a failed send with the same clientMessageId and updates the thread on success', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [conversation], page: 1, limit: 30, hasMore: false,
    })
    chatService.getMessages.mockResolvedValue({
      messages: [employeeMessage], nextBeforeId: employeeMessage.id, hasMore: false,
    })
    chatService.sendMessage
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({
        message: { id: 25, senderId: 'customer-1', content: 'Tư vấn giúp tôi', createdAt: '2026-06-10T09:01:00.000Z' },
        created: true,
      })
    renderChat()

    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
    await screen.findByText(employeeMessage.content)
    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Tư vấn giúp tôi')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    expect(await screen.findByText('Network unavailable')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Thử gửi lại' }))
    expect(await screen.findByText('Tư vấn giúp tôi')).toBeInTheDocument()
    expect(chatService.sendMessage).toHaveBeenNthCalledWith(1, 12, {
      content: 'Tư vấn giúp tôi',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
    })
    expect(chatService.sendMessage).toHaveBeenNthCalledWith(2, 12, {
      content: 'Tư vấn giúp tôi',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
    })
  })

  it('keeps old branch history visible and disables new messages when that branch is inactive', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [{ ...conversation, branchId: 99, branchName: 'Chi nhánh cũ' }],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    chatService.getMessages.mockResolvedValue({
      messages: [employeeMessage],
      nextBeforeId: employeeMessage.id,
      hasMore: false,
    })
    renderChat()

    await user.click(await screen.findByRole('button', { name: /Chi nhánh cũ/ }))
    expect(await screen.findByText(employeeMessage.content)).toBeInTheDocument()
    expect(screen.getByText(/không còn hoạt động/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Nội dung tin nhắn')).toBeDisabled()
  })

  it('lets Employee start a direct conversation with a Manager from the current branch', async () => {
    const user = userEvent.setup()
    chatService.getBranchManagers.mockResolvedValue({
      items: [{ id: 'manager-1', fullName: 'Quản lý chi nhánh', role: 'Manager' }],
    })
    render(<ChatWorkspace currentUser={{ id: 'employee-1', role: 'Employee', branchId: 7 }} />)

    await user.selectOptions(await screen.findByLabelText('Chat với Manager cùng chi nhánh'), 'manager-1')
    await user.click(screen.getByRole('button', { name: 'Bắt đầu chat' }))

    expect(await screen.findByRole('heading', { name: 'Quản lý chi nhánh' })).toBeInTheDocument()
    expect(chatService.openDirectConversation).toHaveBeenCalledWith('manager-1')
  })

  it('shows Customer and the specific other Employee correctly in a shared branch inbox', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [{
        ...conversation,
        customerName: 'Khách hàng A',
      }],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    chatService.getMessages.mockResolvedValue({
      messages: [
        {
          id: 24,
          senderId: 'customer-a',
          senderName: 'Khách hàng A',
          senderRole: 'Customer',
          content: 'Cần tư vấn sản phẩm',
          createdAt: '2026-06-10T09:00:00.000Z',
        },
        {
          id: 25,
          senderId: 'employee-b',
          senderName: 'Nhân viên B',
          senderRole: 'Employee',
          content: 'Tôi sẽ hỗ trợ bạn',
          createdAt: '2026-06-10T09:01:00.000Z',
        },
      ],
      nextBeforeId: null,
      hasMore: false,
    })
    render(<ChatWorkspace currentUser={{ id: 'employee-a', role: 'Employee', branchId: 7 }} />)

    await user.click(await screen.findByRole('button', { name: /Khách hàng A/ }))

    const customerBubble = (await screen.findByText('Cần tư vấn sản phẩm')).closest('article')
    const employeeBubble = screen.getByText('Tôi sẽ hỗ trợ bạn').closest('article')
    expect(customerBubble).toHaveTextContent('Khách hàng')
    expect(employeeBubble).toHaveTextContent('Nhân viên B')
    expect(employeeBubble).not.toHaveTextContent('Khách hàng')
  })

  it('lets Manager start a direct conversation with an Employee from manager staff', async () => {
    const user = userEvent.setup()
    userService.getManagerStaff.mockResolvedValue({
      users: [
        { id: 'employee-1', full_name: 'Nhân viên cùng chi nhánh', role: 'Employee', isVerified: 1 },
        { id: 'shipper-1', full_name: 'Shipper', role: 'Shipper', isVerified: 1 },
      ],
    })
    chatService.getChatAdmins.mockResolvedValue({
      items: [{ id: 'admin-1', fullName: 'Quản trị viên', role: 'Admin' }],
    })
    render(<ChatWorkspace currentUser={{ id: 'manager-1', role: 'Manager', branchId: 7 }} />)

    await user.selectOptions(
      await screen.findByLabelText('Chat với Employee cùng chi nhánh hoặc Admin'),
      'employee-1'
    )
    expect(screen.queryByRole('option', { name: /Shipper/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bắt đầu chat' }))

    expect(chatService.openDirectConversation).toHaveBeenCalledWith('employee-1')
  })

  it('lets Admin start a direct conversation with a verified Manager', async () => {
    const user = userEvent.setup()
    userService.getAdminUsers.mockResolvedValue({
      users: [{ id: 'manager-1', full_name: 'Quản lý', role: 'Manager', isVerified: 1 }],
    })
    render(<ChatWorkspace currentUser={{ id: 'admin-1', role: 'Admin' }} />)

    await user.selectOptions(await screen.findByLabelText('Chat với Manager'), 'manager-1')
    await user.click(screen.getByRole('button', { name: 'Bắt đầu chat' }))

    expect(chatService.openDirectConversation).toHaveBeenCalledWith('manager-1')
  })
})
