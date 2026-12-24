import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockIo, mockSocket, mockHandlers } = vi.hoisted(() => {
  const handlers = new Map()
  let socket
  socket = {
    auth: null,
    active: false,
    connected: false,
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
      socket.active = true
      socket.connected = true
      return socket
    }),
    disconnect: vi.fn(() => {
      socket.active = false
      socket.connected = false
      return socket
    }),
    timeout: vi.fn(() => socket),
    emit: vi.fn(),
  }
  return {
    mockIo: vi.fn(() => socket),
    mockSocket: socket,
    mockHandlers: handlers,
  }
})

vi.mock('socket.io-client', () => ({ io: mockIo }))
vi.mock('../services/axiosClient', () => ({
  default: { defaults: { baseURL: 'https://api.example.test/api' } },
}))

async function loadChatSocket() {
  return import('../services/chatSocket')
}

function dispatchAuthEvent(name) {
  window.dispatchEvent(new CustomEvent(name))
}

describe('chatSocket service', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mockHandlers.clear()
    mockSocket.auth = null
    mockSocket.active = false
    mockSocket.connected = false
    localStorage.clear()
    sessionStorage.clear()
    sessionStorage.setItem('accessToken', 'initial-access-token')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates one socket singleton with the API origin and the current handshake token', async () => {
    const { acquireChatSocket } = await loadChatSocket()
    const first = acquireChatSocket()
    const second = acquireChatSocket()

    expect(mockIo).toHaveBeenCalledTimes(1)
    expect(mockIo).toHaveBeenCalledWith('https://api.example.test', expect.objectContaining({
      autoConnect: false,
      withCredentials: true,
    }))
    expect(mockSocket.auth).toEqual({ token: 'initial-access-token' })
    expect(mockSocket.connect).toHaveBeenCalledTimes(1)
    expect(first.socket).toBe(second.socket)

    first.release()
    expect(mockSocket.disconnect).not.toHaveBeenCalled()
    second.release()
    expect(mockSocket.auth).toEqual({ token: null })
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(1)
  })

  it('re-authenticates with a refreshed token and disconnects on session end', async () => {
    const { acquireChatSocket } = await loadChatSocket()
    const lease = acquireChatSocket()

    sessionStorage.setItem('accessToken', 'refreshed-access-token')
    dispatchAuthEvent('sern:session-refreshed')
    expect(mockSocket.auth).toEqual({ token: 'refreshed-access-token' })
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(1)
    expect(mockSocket.connect).toHaveBeenCalledTimes(2)

    dispatchAuthEvent('sern:session-expired')
    expect(mockSocket.auth).toEqual({ token: null })
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(2)
    lease.release()
  })

  it('uses the cross-tab storage event token and disconnects without reusing a removed token', async () => {
    const { acquireChatSocket } = await loadChatSocket()
    const lease = acquireChatSocket()

    localStorage.setItem('accessToken', 'new-tab-access-token')
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'accessToken',
      oldValue: 'initial-access-token',
      newValue: 'new-tab-access-token',
      storageArea: localStorage,
    }))

    expect(mockSocket.auth).toEqual({ token: 'new-tab-access-token' })
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(1)
    expect(mockSocket.connect).toHaveBeenCalledTimes(2)

    localStorage.removeItem('accessToken')
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'accessToken',
      oldValue: 'new-tab-access-token',
      newValue: null,
      storageArea: localStorage,
    }))

    expect(mockSocket.auth).toEqual({ token: null })
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(2)
    expect(mockSocket.connect).toHaveBeenCalledTimes(2)
    lease.release()
  })

  it('removes only its own auth listeners and does not duplicate them after StrictMode-style cleanup', async () => {
    const externalListener = vi.fn()
    window.addEventListener('sern:session-refreshed', externalListener)
    const { acquireChatSocket } = await loadChatSocket()

    const firstLease = acquireChatSocket()
    firstLease.release()
    const secondLease = acquireChatSocket()
    sessionStorage.setItem('accessToken', 'next-access-token')
    dispatchAuthEvent('sern:session-refreshed')

    expect(externalListener).toHaveBeenCalledTimes(1)
    expect(mockSocket.connect).toHaveBeenCalledTimes(3)

    secondLease.release()
    dispatchAuthEvent('sern:session-refreshed')
    expect(externalListener).toHaveBeenCalledTimes(2)
    window.removeEventListener('sern:session-refreshed', externalListener)
  })

  it('distinguishes successful acknowledgements, server errors, and transport timeouts', async () => {
    const { emitChatEvent, isChatSocketTransportError } = await loadChatSocket()
    mockSocket.connected = true

    mockSocket.emit.mockImplementationOnce((event, payload, acknowledge) => {
      acknowledge(null, { success: true, data: { conversationId: payload.conversationId } })
    })
    await expect(emitChatEvent(mockSocket, 'chat:join', { conversationId: 12 }))
      .resolves.toEqual({ conversationId: 12 })

    mockSocket.emit.mockImplementationOnce((event, payload, acknowledge) => {
      acknowledge(null, { success: false, error: { code: 'CONVERSATION_UNAVAILABLE', message: 'Unavailable' } })
    })
    await expect(emitChatEvent(mockSocket, 'chat:join', { conversationId: 99 }))
      .rejects.toMatchObject({ kind: 'server', code: 'CONVERSATION_UNAVAILABLE' })

    mockSocket.emit.mockImplementationOnce((event, payload, acknowledge) => {
      acknowledge(new Error('timeout'))
    })
    const timeoutRequest = emitChatEvent(mockSocket, 'chat:send-message', {})
    await expect(timeoutRequest).rejects.toMatchObject({ kind: 'transport' })
    await timeoutRequest.catch((error) => expect(isChatSocketTransportError(error)).toBe(true))
  })
})
