import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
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
    getContacts: vi.fn(),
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
  return render(<ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />)
}

beforeEach(() => {
  branchService.getPublicBranches.mockResolvedValue({ status: 'success', data: [activeBranch] })
  chatService.getConversations.mockResolvedValue({ items: [], page: 1, limit: 30, hasMore: false })
  chatService.getMessages.mockResolvedValue({ messages: [], nextBeforeId: null, hasMore: false })
  chatService.markRead.mockResolvedValue({ conversationId: conversation.id, lastReadAt: '2026-06-10T09:00:00.000Z' })
  chatService.openBranchConversation.mockResolvedValue({ conversation, created: true })
  chatService.getBranchManagers.mockResolvedValue({ items: [] })
  chatService.getChatAdmins.mockResolvedValue({ items: [] })
  chatService.getContacts.mockResolvedValue({ items: [] })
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

describe('ChatWorkspace', () => {
  it('opens a branch conversation, loads history, and marks it read', async () => {
    const user = userEvent.setup()
    renderChat()

    await user.selectOptions(await screen.findByLabelText('Bắt đầu với chi nhánh'), '7')
    await user.click(screen.getByRole('button', { name: 'Bắt đầu tư vấn' }))

    await screen.findByRole('heading', { name: activeBranch.name })
    expect(screen.getByText('0/2000')).toBeInTheDocument()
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

  it('removes manual refresh controls and the staff subtitle while keeping an accessible contact label', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [conversation], page: 1, limit: 30, hasMore: false,
    })
    chatService.getMessages.mockResolvedValue({
      messages: [employeeMessage], nextBeforeId: employeeMessage.id, hasMore: false,
    })
    chatService.getContacts.mockResolvedValue({
      items: [{ id: 'manager-1', fullName: 'Quản lý', role: 'Manager', isVerified: 1 }],
    })
    const { container } = render(
      <ChatWorkspace currentUser={{ id: 'admin-1', role: 'Admin' }} />
    )

    await screen.findByRole('heading', { name: 'Trò chuyện' })
    expect(screen.queryByText('Xem và trả lời các hội thoại bạn được phép truy cập.')).not.toBeInTheDocument()
    expect(container.querySelector('.customer-chat-heading-icon')).toBeNull()
    expect(container.querySelector('.customer-chat-conversation-icon')).toBeNull()
    expect(container.querySelector('label[for="chat-contact"]')).toHaveClass('customer-chat-sr-only')
    expect(screen.getByLabelText('Chat với Manager')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
    expect(await screen.findByText(employeeMessage.content)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Làm mới tin nhắn' })).not.toBeInTheDocument()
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
    chatService.getContacts.mockResolvedValue({
      items: [{ id: 'manager-1', fullName: 'Quản lý chi nhánh', role: 'Manager', isVerified: 1 }],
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
    chatService.getContacts.mockResolvedValue({
      items: [
        { id: 'employee-1', fullName: 'Nhân viên cùng chi nhánh', role: 'Employee', isVerified: 1 },
        { id: 'shipper-1', fullName: 'Shipper', role: 'Shipper', isVerified: 1 },
        { id: 'admin-1', fullName: 'Quản trị viên', role: 'Admin', isVerified: 1 },
      ],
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
    chatService.getContacts.mockResolvedValue({
      items: [{ id: 'manager-1', fullName: 'Quản lý', role: 'Manager', isVerified: 1 }],
    })
    render(<ChatWorkspace currentUser={{ id: 'admin-1', role: 'Admin' }} />)

    await user.selectOptions(await screen.findByLabelText('Chat với Manager'), 'manager-1')
    await user.click(screen.getByRole('button', { name: 'Bắt đầu chat' }))

    expect(chatService.openDirectConversation).toHaveBeenCalledWith('manager-1')
  })

  it('shows only the branch name for Customer and preserves sidebar selection', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [{
        ...conversation,
        customerAvatar: '/customer-self.png',
        peerAvatar: '/employee-avatar.png',
      }],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const { container } = render(
      <ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer', avatar: '/customer-self.png' }} />
    )

    const conversationButton = await screen.findByRole('button', { name: /Chi nhánh Quận 1/ })
    expect(conversationButton).toHaveTextContent('Chi nhánh Quận 1')
    expect(conversationButton.querySelector('.shared-avatar')).toBeNull()
    expect(conversationButton.querySelector('svg')).toBeNull()
    expect(container.querySelector('.customer-chat-sidebar img')).toBeNull()
    expect(container.querySelector('.customer-chat-messages .shared-avatar')).toBeNull()
    expect(container.querySelector('.customer-chat-thread-header .shared-avatar')).toBeNull()
    expect(chatService.getConversations).toHaveBeenCalledTimes(1)

    await user.click(conversationButton)
    await waitFor(() => {
      expect(chatService.getMessages).toHaveBeenCalledWith(conversation.id, { beforeId: null, limit: 30 })
    })
    expect(chatService.getConversations).toHaveBeenCalledTimes(1)
  })

  it('shows the Customer avatar for Employee branch conversations and initials when it is missing', async () => {
    chatService.getConversations.mockResolvedValue({
      items: [
        {
          ...conversation,
          customerName: 'Khách hàng A',
          customerAvatar: '/customer-a.png',
          peerAvatar: '/another-employee.png',
        },
        {
          ...conversation,
          id: 13,
          customerName: 'Nora',
          customerAvatar: null,
          peerAvatar: '/employee-self.png',
        },
      ],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const { container } = render(
      <ChatWorkspace currentUser={{ id: 'employee-1', role: 'Employee', branchId: 7, avatar: '/employee-self.png' }} />
    )

    const customerRow = await screen.findByRole('button', { name: /Khách hàng A/ })
    const noAvatarRow = await screen.findByRole('button', { name: /Nora/ })
    expect(customerRow.querySelector('img')).toHaveAttribute('src', '/customer-a.png')
    expect(noAvatarRow.querySelector('.shared-avatar-fallback')).toHaveTextContent('N')
    expect(container.querySelector('img[src="/another-employee.png"]')).toBeNull()
    expect(container.querySelector('img[src="/employee-self.png"]')).toBeNull()
    expect(chatService.getConversations).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      role: 'Employee',
      conversationType: 'EMPLOYEE_MANAGER',
      peerName: 'Manager peer',
      peerRole: 'Manager',
      peerAvatar: '/manager-peer.png',
    },
    {
      role: 'Manager',
      conversationType: 'ADMIN_MANAGER',
      peerName: 'Admin peer',
      peerRole: 'Admin',
      peerAvatar: '/admin-peer.png',
    },
    {
      role: 'Admin',
      conversationType: 'ADMIN_MANAGER',
      peerName: 'Manager peer',
      peerRole: 'Manager',
      peerAvatar: '/manager-peer.png',
    },
  ])('shows the peer avatar for $role direct conversations', async ({
    role,
    conversationType,
    peerName,
    peerRole,
    peerAvatar,
  }) => {
    chatService.getConversations.mockResolvedValue({
      items: [{
        id: 31,
        conversationType,
        customerAvatar: '/wrong-customer.png',
        peerName,
        peerRole,
        peerAvatar,
      }],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const { container } = render(
      <ChatWorkspace currentUser={{
        id: `${role.toLowerCase()}-self`,
        role,
        branchId: 7,
        avatar: '/current-user.png',
      }} />
    )

    await screen.findByRole('button', { name: new RegExp(peerName) })
    expect(container.querySelector('.customer-chat-conversation img')).toHaveAttribute('src', peerAvatar)
    expect(container.querySelector('img[src="/wrong-customer.png"]')).toBeNull()
    expect(container.querySelector('img[src="/current-user.png"]')).toBeNull()
    expect(chatService.getConversations).toHaveBeenCalledTimes(1)
  })

  it('uses the Shared Avatar fallback for a broken Chat sidebar image', async () => {
    chatService.getConversations.mockResolvedValue({
      items: [{
        id: 32,
        conversationType: 'EMPLOYEE_MANAGER',
        peerName: 'Linh Manager',
        peerAvatar: '/broken-peer.png',
      }],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const { container } = render(
      <ChatWorkspace currentUser={{ id: 'employee-1', role: 'Employee', branchId: 7 }} />
    )

    const conversationButton = await screen.findByRole('button', { name: /Linh Manager/ })
    fireEvent.error(conversationButton.querySelector('img[src="/broken-peer.png"]'))

    expect(conversationButton.querySelector('img[src="/broken-peer.png"]')).toBeNull()
    expect(conversationButton.querySelector('.shared-avatar-fallback')).toHaveTextContent('L')
    expect(container.querySelector('.customer-chat-messages .shared-avatar')).toBeNull()
  })
})
