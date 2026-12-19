import { afterEach, describe, expect, it, vi } from 'vitest'

const ioMock = vi.hoisted(() => vi.fn())
vi.mock('socket.io-client', () => ({ io: ioMock, default: { io: ioMock } }))
vi.mock('../services/axiosClient', () => ({ default: { defaults: { baseURL: 'http://localhost:5000/api' } } }))

import { acquireChatSocket } from '../services/chatSocket'
import { acquireNotificationSocket } from '../services/notificationSocket'

function makeFakeSocket() {
  const listeners = new Map()
  return {
    connected: false,
    active: false,
    disconnects: 0,
    connect() { this.connected = true },
    disconnect() { this.disconnects += 1; this.connected = false },
    on(event, fn) { listeners.set(event, fn) },
    off(event) { listeners.delete(event) },
    io: { auth: {} },
    listeners,
  }
}

afterEach(() => {
  sessionStorage.clear()
  ioMock.mockReset()
})

describe('scratch: shared realtime lease', () => {
  it('reuses one socket across chat and notifications', () => {
    sessionStorage.setItem('accessToken', 'token-1')
    const fake = makeFakeSocket()
    ioMock.mockReturnValue(fake)

    const chat = acquireChatSocket()
    const notif = acquireNotificationSocket()

    expect(ioMock).toHaveBeenCalledTimes(1)
    expect(chat.socket).toBe(fake)
    expect(notif.socket).toBe(fake)

    chat.release()
    expect(fake.disconnects).toBe(0)
    notif.release()
    expect(fake.disconnects).toBe(1)
  })
})
