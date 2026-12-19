import { acquireRealtimeSocket } from './shared/realtimeSocket'

export const CHAT_EVENTS = Object.freeze({
  join: 'chat:join',
  leave: 'chat:leave',
  sendMessage: 'chat:send-message',
  message: 'chat:message',
  markRead: 'chat:mark-read',
  readUpdated: 'chat:read-updated',
})

const ACK_TIMEOUT_MS = 8000

export function acquireChatSocket() {
  return acquireRealtimeSocket({ missingTokenMessage: 'Không tìm thấy access token cho kết nối Chat.' })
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
