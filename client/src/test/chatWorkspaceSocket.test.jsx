import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
import ChatWorkspace from '../components/ChatWorkspace'
import { mergeReadReceipt } from '../utils/chatReadReceipt'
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
const secondConversation = {
  id: 22,
  conversationType: 'ADMIN_MANAGER',
  peerName: 'Manager B',
  peerRole: 'Manager',
}
const message = {
  id: 24,
  conversationId: conversation.id,
  senderId: 'employee-1',
  senderRole: 'Employee',
  content: 'Tin nhắn cũ',
  createdAt: '2026-06-10T09:00:00.000Z',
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
  if (eventName === 'chat:send-message') {
    return Promise.resolve({
      created: true,
      message: {
        id: 25,
        conversationId: payload.conversationId,
        senderId: 'customer-1',
        senderRole: 'Customer',
        content: payload.content,
        clientMessageId: payload.clientMessageId,
        createdAt: '2026-06-10T09:11:00.000Z',
      },
    })
  }
  return Promise.resolve({})
}

function dispatchSocketEvent(eventName, payload) {
  for (const callback of mockSocketHandlers.get(eventName) || []) callback(payload)
}

async function openConversation(items = [conversation]) {
  const user = userEvent.setup()
  chatService.getConversations.mockResolvedValue({
    items,
    page: 1,
    limit: 30,
    hasMore: false,
  })
  user.view = render(<ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />)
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
    message: { ...message, id: 25, senderId: 'customer-1', content: 'REST message' },
  })
  createClientMessageId.mockReturnValue('5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2')
  userService.getManagerStaff.mockResolvedValue({ users: [] })
  userService.getAdminUsers.mockResolvedValue({ users: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ChatWorkspace Socket.IO integration', () => {
  it('joins the selected conversation, leaves it on switch, and cleans up listeners on unmount', async () => {
    const user = await openConversation([conversation, secondConversation])
    await user.click(screen.getByRole('button', { name: /Manager B/ }))

    await waitFor(() => {
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:leave',
        { conversationId: conversation.id }
      )
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:join',
        { conversationId: secondConversation.id }
      )
    })

    user.view.unmount()

    await waitFor(() => {
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:leave',
        { conversationId: secondConversation.id }
      )
    })
    expect(mockSocketHandlers.get('chat:message')?.size).toBe(0)
  })

  it('leaves a stale join after a fast conversation switch', async () => {
    let resolveFirstJoin
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => {
      if (eventName === 'chat:join' && payload.conversationId === conversation.id) {
        return new Promise((resolve) => {
          resolveFirstJoin = resolve
        })
      }
      return emitDefault(client, eventName, payload)
    })

    const user = await openConversation([conversation, secondConversation])
    await waitFor(() => expect(resolveFirstJoin).toBeTypeOf('function'))
    await user.click(screen.getByRole('button', { name: /Manager B/ }))
    await waitFor(() => {
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:join',
        { conversationId: secondConversation.id }
      )
    })

    resolveFirstJoin({ conversationId: conversation.id })
    await waitFor(() => {
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:leave',
        { conversationId: conversation.id }
      )
    })
  })

  it('ignores events for another conversation and upserts current-conversation messages', async () => {
    await openConversation([conversation, secondConversation])
    dispatchSocketEvent('chat:message', {
      ...message,
      id: 90,
      conversationId: secondConversation.id,
      content: 'Wrong conversation',
    })
    expect(screen.queryByText('Wrong conversation')).not.toBeInTheDocument()

    dispatchSocketEvent('chat:message', { ...message, content: 'Realtime reply' })
    expect(await screen.findByText('Realtime reply')).toBeInTheDocument()
  })

  it('keeps the peer avatar when a Socket.IO message updates its conversation row', async () => {
    const user = userEvent.setup()
    const directConversation = {
      id: 33,
      conversationType: 'EMPLOYEE_MANAGER',
      peerName: 'Manager peer',
      peerRole: 'Manager',
      peerAvatar: '/manager-peer.png',
    }
    chatService.getConversations.mockResolvedValue({
      items: [directConversation],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    const { container } = render(
      <ChatWorkspace currentUser={{ id: 'employee-1', role: 'Employee', branchId: 7 }} />
    )

    const conversationButton = await screen.findByRole('button', { name: /Manager peer/ })
    expect(conversationButton.querySelector('img')).toHaveAttribute('src', '/manager-peer.png')
    await user.click(conversationButton)
    await waitFor(() => {
      expect(mockEmitChatEvent).toHaveBeenCalledWith(
        mockSocket,
        'chat:join',
        { conversationId: directConversation.id }
      )
    })

    dispatchSocketEvent('chat:message', {
      id: 98,
      conversationId: directConversation.id,
      senderId: 'manager-1',
      senderName: 'Manager peer',
      senderRole: 'Manager',
      content: 'Socket avatar update',
      createdAt: '2026-06-10T09:30:00.000Z',
    })

    await waitFor(() => {
      expect(container.querySelector('.customer-chat-messages')).toHaveTextContent('Socket avatar update')
    })
    expect(container.querySelector('.customer-chat-conversation img')).toHaveAttribute('src', '/manager-peer.png')
    expect(chatService.getConversations).toHaveBeenCalledTimes(1)
  })

  it('sends through Socket.IO and deduplicates an event arriving before its acknowledgement', async () => {
    const user = await openConversation()
    const sentMessage = {
      id: 25,
      conversationId: conversation.id,
      senderId: 'customer-1',
      senderRole: 'Customer',
      content: 'Realtime send',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
      createdAt: '2026-06-10T09:11:00.000Z',
    }
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => {
      if (eventName === 'chat:send-message') {
        dispatchSocketEvent('chat:message', sentMessage)
        return Promise.resolve({ message: sentMessage, created: true })
      }
      return emitDefault(client, eventName, payload)
    })

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Realtime send')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    await waitFor(() => expect(screen.getAllByText('Realtime send')).toHaveLength(1))
    expect(mockEmitChatEvent).toHaveBeenCalledWith(mockSocket, 'chat:send-message', {
      conversationId: conversation.id,
      content: 'Realtime send',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
    })
    expect(chatService.sendMessage).not.toHaveBeenCalled()
  })

  it('falls back to REST after a transport timeout with the same clientMessageId', async () => {
    const user = await openConversation()
    chatService.sendMessage.mockResolvedValueOnce({
      created: true,
      message: {
        id: 26,
        conversationId: conversation.id,
        senderId: 'customer-1',
        content: 'Fallback message',
      },
    })
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:send-message'
        ? Promise.reject(Object.assign(new Error('ack timeout'), { kind: 'transport' }))
        : emitDefault(client, eventName, payload)
    ))

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Fallback message')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => expect(chatService.sendMessage).toHaveBeenCalledWith(conversation.id, {
      content: 'Fallback message',
      clientMessageId: '5c6e04e4-8e33-4bac-9fb5-23f33f5dc8c2',
    }))
    expect(await screen.findByText('Fallback message')).toBeInTheDocument()
  })

  it('does not expose a failed retry from one conversation after switching conversations', async () => {
    const user = await openConversation([conversation, secondConversation])
    createClientMessageId
      .mockReturnValueOnce('message-a')
      .mockReturnValueOnce('message-b')
    chatService.sendMessage
      .mockRejectedValueOnce(new Error('REST unavailable'))
      .mockResolvedValueOnce({
        created: true,
        message: {
          id: 27,
          conversationId: secondConversation.id,
          senderId: 'customer-1',
          content: 'Message for B',
        },
      })
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:send-message'
        ? Promise.reject(Object.assign(new Error('ack timeout'), { kind: 'transport' }))
        : emitDefault(client, eventName, payload)
    ))

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Message for A')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    expect(await screen.findByText('REST unavailable')).toBeInTheDocument()
    expect(chatService.sendMessage).toHaveBeenCalledWith(conversation.id, {
      content: 'Message for A',
      clientMessageId: 'message-a',
    })

    await user.click(screen.getByRole('button', { name: /Manager B/ }))
    expect(screen.getByLabelText('Nội dung tin nhắn')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Thử gửi lại' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Message for B')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(chatService.sendMessage).toHaveBeenNthCalledWith(2, secondConversation.id, {
        content: 'Message for B',
        clientMessageId: 'message-b',
      })
    })
    expect(chatService.sendMessage).not.toHaveBeenCalledWith(secondConversation.id, {
      content: 'Message for A',
      clientMessageId: 'message-a',
    })
  })

  it('ignores a late send failure after switching conversations', async () => {
    const user = await openConversation([conversation, secondConversation])
    let rejectSendA
    createClientMessageId
      .mockReturnValueOnce('message-a')
      .mockReturnValueOnce('message-b')
    chatService.sendMessage
      .mockImplementationOnce(() => new Promise((resolve, reject) => {
        rejectSendA = reject
      }))
      .mockResolvedValueOnce({
        created: true,
        message: {
          id: 28,
          conversationId: secondConversation.id,
          senderId: 'customer-1',
          content: 'Message for B',
        },
      })
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:send-message'
        ? Promise.reject(Object.assign(new Error('ack timeout'), { kind: 'transport' }))
        : emitDefault(client, eventName, payload)
    ))

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Message for A')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    await waitFor(() => expect(rejectSendA).toBeTypeOf('function'))

    await user.click(screen.getByRole('button', { name: /Manager B/ }))
    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Message for B')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    expect(await screen.findByText('Message for B')).toBeInTheDocument()

    await act(async () => {
      rejectSendA(new Error('Late failure from A'))
      await Promise.resolve()
    })

    expect(screen.queryByText('Late failure from A')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nội dung tin nhắn')).toHaveValue('')
    expect(chatService.sendMessage).toHaveBeenNthCalledWith(2, secondConversation.id, {
      content: 'Message for B',
      clientMessageId: 'message-b',
    })
  })

  it('does not fall back to REST for a server business or authorization error', async () => {
    const user = await openConversation()
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:send-message'
        ? Promise.reject(Object.assign(new Error('Conversation is not available.'), {
          kind: 'server',
          code: 'CONVERSATION_UNAVAILABLE',
        }))
        : emitDefault(client, eventName, payload)
    ))

    await user.type(screen.getByLabelText('Nội dung tin nhắn'), 'Rejected message')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Conversation is not available.')
    expect(chatService.sendMessage).not.toHaveBeenCalled()
  })

  it('surfaces a conversation join authorization error from its acknowledgement', async () => {
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:join'
        ? Promise.reject(Object.assign(new Error('Conversation is not available.'), {
          kind: 'server',
          code: 'CONVERSATION_UNAVAILABLE',
        }))
        : emitDefault(client, eventName, payload)
    ))
    await openConversation()

    expect(await screen.findByText('Conversation is not available.')).toBeInTheDocument()
  })

  it('updates read receipts only for the active conversation', async () => {
    await openConversation([conversation, secondConversation])
    expect(mockEmitChatEvent).toHaveBeenCalledWith(
      mockSocket,
      'chat:mark-read',
      { conversationId: conversation.id }
    )
    expect(chatService.markRead).not.toHaveBeenCalled()

    dispatchSocketEvent('chat:read-updated', {
      conversationId: secondConversation.id,
      readerId: 'employee-2',
      lastReadAt: '2026-06-10T09:20:00.000Z',
    })
    expect(screen.queryByText(/Thành viên đã đọc lúc/)).not.toBeInTheDocument()

    dispatchSocketEvent('chat:read-updated', {
      conversationId: conversation.id,
      readerId: 'employee-2',
      lastReadAt: '2026-06-10T09:20:00.000Z',
    })
    const receipt = await screen.findByText(/Thành viên đã đọc lúc/)
    const expectedReadTime = new Date('2026-06-10T09:20:00.000Z').toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    })
    expect(receipt).toHaveTextContent(expectedReadTime)

    dispatchSocketEvent('chat:read-updated', {
      conversationId: conversation.id,
      readerId: 'employee-2',
      lastReadAt: '2026-06-10T09:10:00.000Z',
    })
    expect(receipt).toHaveTextContent(expectedReadTime)
  })

  it('merges REST and Socket receipts monotonically by normalized timestamp', () => {
    const restReceipt = mergeReadReceipt(
      {},
      conversation.id,
      'employee-2',
      '2026-06-10T12:20:00+03:00'
    )
    const staleSocketReceipt = mergeReadReceipt(
      restReceipt,
      conversation.id,
      'employee-2',
      '2026-06-10T09:10:00.000Z'
    )
    expect(staleSocketReceipt).toBe(restReceipt)

    const newerSocketReceipt = mergeReadReceipt(
      staleSocketReceipt,
      conversation.id,
      'employee-2',
      '2026-06-10T09:30:00.000Z'
    )
    const lateRestReceipt = mergeReadReceipt(
      newerSocketReceipt,
      conversation.id,
      'employee-2',
      '2026-06-10T09:20:00.000Z'
    )

    expect(newerSocketReceipt['12']['employee-2']).toBe('2026-06-10T09:30:00.000Z')
    expect(lateRestReceipt).toBe(newerSocketReceipt)
  })

  it('keeps newer receipts on stale events and accepts a newer receipt after an older one', () => {
    const newest = '2026-06-10T09:20:00.000Z'
    const oldest = '2026-06-10T09:10:00.000Z'
    const latestFirst = mergeReadReceipt({}, conversation.id, 'employee-2', newest)
    expect(mergeReadReceipt(latestFirst, conversation.id, 'employee-2', oldest)).toBe(latestFirst)

    const oldestFirst = mergeReadReceipt({}, conversation.id, 'employee-2', oldest)
    const updated = mergeReadReceipt(oldestFirst, conversation.id, 'employee-2', newest)
    expect(updated['12']['employee-2']).toBe(newest)
  })

  it('does not replace equal timestamps or mix receipts between conversations', () => {
    const first = mergeReadReceipt(
      {},
      conversation.id,
      'employee-2',
      '2026-06-10T12:20:00+03:00'
    )
    expect(mergeReadReceipt(
      first,
      conversation.id,
      'employee-2',
      '2026-06-10T09:20:00.000Z'
    )).toBe(first)

    const second = mergeReadReceipt(
      first,
      secondConversation.id,
      'employee-2',
      '2026-06-10T09:30:00.000Z'
    )
    expect(second['12']['employee-2']).toBe('2026-06-10T09:20:00.000Z')
    expect(second['22']['employee-2']).toBe('2026-06-10T09:30:00.000Z')
  })

  it('falls back to REST for a read transport timeout, but not for a server rejection', async () => {
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:mark-read'
        ? Promise.reject(Object.assign(new Error('ack timeout'), { kind: 'transport' }))
        : emitDefault(client, eventName, payload)
    ))
    await openConversation()
    await waitFor(() => expect(chatService.markRead).toHaveBeenCalledWith(conversation.id))

    cleanup()
    vi.clearAllMocks()
    mockSocketHandlers.clear()
    mockSocket.connected = true
    mockSocket.active = true
    mockEmitChatEvent.mockImplementation((client, eventName, payload) => (
      eventName === 'chat:mark-read'
        ? Promise.reject(Object.assign(new Error('Read denied'), { kind: 'server', code: 'CONVERSATION_UNAVAILABLE' }))
        : emitDefault(client, eventName, payload)
    ))
    chatService.getConversations.mockResolvedValue({
      items: [conversation],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    render(<ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))

    await screen.findByRole('alert')
    expect(chatService.markRead).not.toHaveBeenCalled()
  })

  it('rejoins and reloads the active history after reconnect without losing existing messages', async () => {
    chatService.getConversations.mockResolvedValue({
      items: [conversation],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    chatService.getMessages.mockResolvedValue({
      messages: [message],
      nextBeforeId: message.id,
      hasMore: true,
    })
    await openConversation()
    await waitFor(() => expect(chatService.getMessages).toHaveBeenCalledTimes(1))

    mockSocket.connected = false
    dispatchSocketEvent('disconnect', 'transport close')
    mockSocket.connected = true
    dispatchSocketEvent('connect')

    await waitFor(() => expect(chatService.getMessages).toHaveBeenCalledTimes(2))
    expect(screen.getByText(message.content)).toBeInTheDocument()
    expect(mockEmitChatEvent).toHaveBeenCalledWith(
      mockSocket,
      'chat:join',
      { conversationId: conversation.id }
    )
  })

  it('keeps one listener set under React StrictMode', async () => {
    const user = userEvent.setup()
    chatService.getConversations.mockResolvedValue({
      items: [conversation],
      page: 1,
      limit: 30,
      hasMore: false,
    })
    render(
      <StrictMode>
        <ChatWorkspace currentUser={{ id: 'customer-1', role: 'Customer' }} />
      </StrictMode>
    )
    await user.click(await screen.findByRole('button', { name: /Chi nhánh Quận 1/ }))

    await waitFor(() => expect(mockSocketHandlers.get('chat:message')?.size).toBe(1))
    expect(mockSocketHandlers.get('chat:read-updated')?.size).toBe(1)
  })
})
