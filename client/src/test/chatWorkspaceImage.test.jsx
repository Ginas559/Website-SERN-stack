import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
import ChatWorkspace from '../components/ChatWorkspace'
import userService from '../services/userService'

const {
  mockSocket,
  mockSocketHandlers,
  mockAcquireChatSocket,
  mockEmitChatEvent,
} = vi.hoisted(() => {
  const handlers = new Map()
  let socket
  socket = {
    connected: true,
    active: true,
    on: vi.fn((event, callback) => {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event).add(callback)
      return socket
    }),
    off: vi.fn((event, callback) => {
      handlers.get(event)?.delete(callback)
      return socket
    }),
    connect: vi.fn(() => {
      socket.connected = true
      socket.active = true
      return socket
    }),
    disconnect: vi.fn(() => {
      socket.connected = false
      socket.active = false
      return socket
    }),
  }
  return {
    mockSocket: socket,
    mockSocketHandlers: handlers,
    mockAcquireChatSocket: vi.fn(() => ({ socket, release: vi.fn() })),
    mockEmitChatEvent: vi.fn(),
  }
})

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

vi.mock('../services/chatSocket', () => ({
  CHAT_EVENTS: {
    join: 'chat:join',
    leave: 'chat:leave',
    sendMessage: 'chat:send-message',
    message: 'chat:message',
    markRead: 'chat:mark-read',
    readUpdated: 'chat:read-updated',
  },
  acquireChatSocket: mockAcquireChatSocket,
  emitChatEvent: mockEmitChatEvent,
  isChatSocketTransportError: (error) => error?.kind === 'transport',
}))

const conversation = {
  id: 12,
  conversationType: 'CUSTOMER_BRANCH',
  branchId: 7,
  branchName: 'Chi nhánh Quận 1',
  branchCode: 'CN01',
}

function emitDefault(client, eventName, payload) {
  if (eventName === 'chat:join' || eventName === 'chat:leave') {
    return Promise.resolve({ conversationId: payload.conversationId })
  }
  if (eventName === 'chat:mark-read') {
    return Promise.resolve({
      conversationId: payload.conversationId,
      lastReadAt: '2026-06-10T09:10:00.000Z',
    })
  }
  return Promise.resolve({})
}

function dispatchSocketEvent(eventName, payload) {
  for (const callback of mockSocketHandlers.get(eventName) || []) callback(payload)
}

function pngFile(name = 'photo.png') {
  return new File([new Uint8Array([0x89, 0x50, 0x4E, 0x47])], name, { type: 'image/png' })
}

function attachImage(file) {
  const input = document.querySelector('.customer-chat-composer input[type="file"]')
  fireEvent.change(input, { target: { files: [file] } })
  return input
}

async function openConversation() {
  const user = userEvent.setup()
  chatService.getConversations.mockResolvedValue({
    items: [conversation],
    page: 1,
    limit: 30,
    hasMore: false,
  })
  render(<ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />)
  await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
  await waitFor(() => {
    expect(mockEmitChatEvent).toHaveBeenCalledWith(
      mockSocket,
      'chat:join',
      { conversationId: conversation.id }
    )
  })
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSocketHandlers.clear()
  mockSocket.connected = true
  mockSocket.active = true
  mockEmitChatEvent.mockImplementation(emitDefault)
  URL.createObjectURL = vi.fn(() => 'blob:chat-image-preview')
  URL.revokeObjectURL = vi.fn()
  branchService.getPublicBranches.mockResolvedValue({
    data: [{ id: 7, name: 'Chi nhánh Quận 1', code: 'CN01', is_active: 1, isDelete: 0 }],
  })
  chatService.getConversations.mockResolvedValue({
    items: [],
    page: 1,
    limit: 30,
    hasMore: false,
  })
  chatService.getMessages.mockResolvedValue({
    messages: [],
    nextBeforeId: null,
    hasMore: false,
  })
  chatService.getContacts.mockResolvedValue({ items: [] })
  chatService.markRead.mockResolvedValue({
    conversationId: conversation.id,
    lastReadAt: '2026-06-10T09:10:00.000Z',
  })
  chatService.sendMessage.mockResolvedValue({
    created: true,
    message: {
      id: 25,
      conversationId: conversation.id,
      senderId: 'customer-1',
      senderRole: 'Customer',
      content: '',
      imageUrl: 'https://cdn.example/website/chat/12/photo.png',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
      createdAt: '2026-06-10T09:11:00.000Z',
    },
  })
  createClientMessageId.mockReturnValue('5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2')
  userService.getManagerStaff.mockResolvedValue({ users: [] })
  userService.getAdminUsers.mockResolvedValue({ users: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('ChatWorkspace image composer', () => {
  it('shows a removable preview with object URL after picking a valid image', async () => {
    await openConversation()
    const file = pngFile('hang-sach.png')

    expect(screen.getByRole('button', { name: 'Gửi tin nhắn' })).toBeDisabled()
    attachImage(file)

    expect(await screen.findByText('hang-sach.png')).toBeInTheDocument()
    expect(screen.getByAltText('Xem trước ảnh đính kèm')).toHaveAttribute('src', 'blob:chat-image-preview')
    expect(screen.getByRole('button', { name: 'Gửi tin nhắn' })).not.toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Xóa ảnh đính kèm' }))
    expect(screen.queryByText('hang-sach.png')).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:chat-image-preview')
    expect(screen.getByRole('button', { name: 'Gửi tin nhắn' })).toBeDisabled()
  })

  it('sends an image-only message through REST with the imageFile and never through Socket.IO', async () => {
    const user = await openConversation()

    attachImage(pngFile())
    await user.click(await screen.findByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => expect(chatService.sendMessage).toHaveBeenCalledWith(12, {
      content: '',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
      imageFile: expect.any(File),
    }))
    expect(mockEmitChatEvent).not.toHaveBeenCalledWith(
      mockSocket,
      'chat:send-message',
      expect.anything()
    )
    expect(await screen.findByAltText('Ảnh đính kèm trong tin nhắn')).toHaveAttribute(
      'src',
      'https://cdn.example/website/chat/12/photo.png'
    )
    expect(screen.queryByText('hang-sach.png')).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:chat-image-preview')
  })

  it('sends image plus trimmed text together over REST', async () => {
    const user = await openConversation()
    chatService.sendMessage.mockResolvedValue({
      created: true,
      message: {
        id: 27,
        conversationId: conversation.id,
        senderId: 'customer-1',
        senderRole: 'Customer',
        content: 'Sách này còn không?',
        imageUrl: 'https://cdn.example/website/chat/12/photo.png',
        clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
        createdAt: '2026-06-10T09:12:00.000Z',
      },
    })

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), '  Sách này còn không?  ')
    attachImage(pngFile())
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => expect(chatService.sendMessage).toHaveBeenCalledWith(12, {
      content: 'Sách này còn không?',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
      imageFile: expect.any(File),
    }))
    const bubble = screen.getByAltText('Ảnh đính kèm trong tin nhắn').closest('.customer-chat-message')
    expect(bubble).toHaveTextContent('Sách này còn không?')
  })

  it('keeps the same clientMessageId when retrying a failed image send', async () => {
    const user = await openConversation()
    chatService.sendMessage
      .mockRejectedValueOnce(new Error('Mạng chập chờn'))
      .mockResolvedValueOnce({
        created: true,
        message: {
          id: 26,
          conversationId: conversation.id,
          senderId: 'customer-1',
          content: '',
          imageUrl: 'https://cdn.example/website/chat/12/photo.png',
        },
      })

    attachImage(pngFile())
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    expect(await screen.findByText('Mạng chập chờn')).toBeInTheDocument()
    expect(screen.getByText('photo.png')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Thử gửi lại' }))
    await waitFor(() => expect(chatService.sendMessage).toHaveBeenCalledTimes(2))
    expect(chatService.sendMessage).toHaveBeenNthCalledWith(2, 12, {
      content: '',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
      imageFile: expect.any(File),
    })
  })

  it('rejects a non-image file with the shared validator message and never attaches it', async () => {
    await openConversation()

    attachImage(new File(['not-an-image'], 'note.txt', { type: 'text/plain' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.'
    )
    expect(screen.queryByText('note.txt')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gửi tin nhắn' })).toBeDisabled()

    attachImage(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ảnh tải lên không được vượt quá 5 MB.'
    )
    expect(screen.queryByText('big.png')).not.toBeInTheDocument()
    expect(chatService.sendMessage).not.toHaveBeenCalled()
  })

  it('renders received image messages with a safe link and skips empty text nodes', async () => {
    await openConversation()

    dispatchSocketEvent('chat:message', {
      id: 31,
      conversationId: conversation.id,
      senderId: 'employee-1',
      senderRole: 'Employee',
      content: '',
      imageUrl: 'https://cdn.example/website/chat/12/staff-photo.png',
      createdAt: '2026-06-10T09:30:00.000Z',
    })

    const image = await screen.findByAltText('Ảnh đính kèm trong tin nhắn')
    expect(image).toHaveAttribute('src', 'https://cdn.example/website/chat/12/staff-photo.png')
    const link = image.closest('a')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link.parentElement.querySelector('p')).toBeNull()

    dispatchSocketEvent('chat:message', {
      id: 32,
      conversationId: conversation.id,
      senderId: 'employee-1',
      senderRole: 'Employee',
      content: 'Kèm ảnh minh hoạ nhé',
      imageUrl: 'https://cdn.example/website/chat/12/staff-photo-2.png',
      createdAt: '2026-06-10T09:31:00.000Z',
    })
    await waitFor(() => {
      expect(document.querySelector('.customer-chat-messages')).toHaveTextContent('Kèm ảnh minh hoạ nhé')
    })
    expect(screen.getAllByAltText('Ảnh đính kèm trong tin nhắn')).toHaveLength(2)
  })

  it('revokes the object URL when the workspace unmounts with a pending attachment', async () => {
    await openConversation()
    attachImage(pngFile())
    expect(await screen.findByText('photo.png')).toBeInTheDocument()

    cleanup()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:chat-image-preview')
  })

  it('clears the attachment when switching conversations', async () => {
    const otherConversation = {
      id: 22,
      conversationType: 'ADMIN_MANAGER',
      peerName: 'Manager B',
      peerRole: 'Manager',
    }
    chatService.getConversations.mockResolvedValue({
      items: [conversation, otherConversation],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const user = userEvent.setup()
    render(<ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />)
    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))
    attachImage(pngFile())
    expect(await screen.findByText('photo.png')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Manager B/ }))
    expect(screen.queryByText('photo.png')).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:chat-image-preview')
  })
})
