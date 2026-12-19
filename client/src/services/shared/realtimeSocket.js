import { io } from 'socket.io-client'
import axiosClient from '../axiosClient'

const DEFAULT_MISSING_TOKEN_MESSAGE = 'Không tìm thấy access token cho kết nối realtime.'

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

export function acquireRealtimeSocket({ missingTokenMessage = DEFAULT_MISSING_TOKEN_MESSAGE } = {}) {
  const token = getAccessToken()
  if (!token) throw new Error(missingTokenMessage)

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
