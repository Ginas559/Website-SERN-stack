import { io } from 'socket.io-client'
import axiosClient from './axiosClient'

export const CHAT_EVENTS = Object.freeze({
  join: 'chat:join',
  leave: 'chat:leave',
  sendMessage: 'chat:send-message',
  message: 'chat:message',
  markRead: 'chat:mark-read',
  readUpdated: 'chat:read-updated',
})

const ACK_TIMEOUT_MS = 8000

let socket
let activeLeases = 0
let currentToken = null

function getAccessToken() {
  return sessionStorage.getItem('accessToken')
}

function createSocket() {
  const apiUrl = axiosClient.defaults.baseURL || window.location.origin
  const origin = new URL(apiUrl, window.location.origin).origin
  socket = io(origin, {
    autoConnect: false,
    withCredentials: true,
    auth: { token: null },
  })
  return socket
}

function getSocket() {
  return socket || createSocket()
}

function disconnectWithClearedAuth() {
  currentToken = null
  if (!socket) return
  socket.auth = { token: null }
  socket.disconnect()
}

function applyToken(token, reconnect = false) {
  if (!socket || !token) {
    disconnectWithClearedAuth()
    return
  }
  if (token === currentToken) return

  currentToken = token
  socket.auth = { token }
  if (reconnect && activeLeases > 0) {
    socket.disconnect()
    socket.connect()
  }
}

function handleSessionRefreshed() {
  applyToken(getAccessToken(), true)
}

function handleSessionEnded() {
  disconnectWithClearedAuth()
}

function handleStorageChange(event) {
  if (event.storageArea && event.storageArea !== localStorage) return
  if (event.key === 'accessToken') {
    applyToken(event.newValue, true)
    return
  }
  if (event.key === null) handleSessionEnded()
}

function attachAuthListeners() {
  window.addEventListener('sern:session-refreshed', handleSessionRefreshed)
  window.addEventListener('sern:session-expired', handleSessionEnded)
  window.addEventListener('sern:account-blocked', handleSessionEnded)
  window.addEventListener('storage', handleStorageChange)
}

function detachAuthListeners() {
  window.removeEventListener('sern:session-refreshed', handleSessionRefreshed)
  window.removeEventListener('sern:session-expired', handleSessionEnded)
  window.removeEventListener('sern:account-blocked', handleSessionEnded)
  window.removeEventListener('storage', handleStorageChange)
}

export function acquireChatSocket() {
  const token = getAccessToken()
  if (!token) throw new Error('Không tìm thấy access token cho kết nối Chat.')

  const client = getSocket()
  if (activeLeases === 0) attachAuthListeners()
  activeLeases += 1
  applyToken(token)
  if (!client.connected && !client.active) client.connect()

  let released = false
  return {
    socket: client,
    release() {
      if (released) return
      released = true
      activeLeases = Math.max(0, activeLeases - 1)
      if (activeLeases === 0) {
        detachAuthListeners()
        disconnectWithClearedAuth()
      }
    },
  }
}

function createSocketError(kind, message, code) {
  const error = new Error(message)
  error.kind = kind
  if (code) error.code = code
  return error
}

export function isChatSocketTransportError(error) {
  return error?.kind === 'transport'
}

export function emitChatEvent(client, eventName, payload) {
  if (!client?.connected) {
    return Promise.reject(createSocketError('transport', 'Socket.IO is not connected.'))
  }

  return new Promise((resolve, reject) => {
    try {
      client.timeout(ACK_TIMEOUT_MS).emit(eventName, payload, (timeoutError, response) => {
        if (timeoutError) {
          reject(createSocketError('transport', 'Socket.IO acknowledgement timed out.'))
          return
        }
        if (!response || response.success !== true) {
          reject(createSocketError(
            'server',
            response?.error?.message || 'Chat operation was rejected.',
            response?.error?.code
          ))
          return
        }
        resolve(response.data)
      })
    } catch (error) {
      reject(createSocketError('transport', error?.message || 'Socket.IO request failed.'))
    }
  })
}
