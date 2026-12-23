import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
import {
  acquireChatSocket,
  CHAT_EVENTS,
  emitChatEvent,
  isChatSocketTransportError,
} from '../services/chatSocket'
import { mergeReadReceipt } from '../utils/chatReadReceipt'
import { validateImageFile } from '../utils/imageUpload'
import userService from '../services/userService'
import Avatar from './common/avatar/Avatar'
import { MaterialCommunityIcon } from './common/Icons'
import './CustomerChatPage.css'

const PAGE_SIZE = 30

function unwrapData(response) {
  return response?.data ?? response
}

function getErrorMessage(error, fallback) {
  return error?.response?.data?.message || error?.message || fallback
}

function mergeMessages(existing, incoming) {
  const messages = []
  for (const message of [...existing, ...incoming]) {
    const duplicateIndex = messages.findIndex((candidate) => (
      (candidate.id != null && message.id != null && String(candidate.id) === String(message.id))
      || (candidate.clientMessageId && message.clientMessageId
        && candidate.clientMessageId === message.clientMessageId)
    ))
    if (duplicateIndex === -1) messages.push(message)
    else messages[duplicateIndex] = { ...messages[duplicateIndex], ...message }
  }
  return messages.sort((first, second) => Number(first.id) - Number(second.id))
}

function formatMessageTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })
}

function getConversationTitle(conversation, role) {
  if (conversation.conversationType === 'CUSTOMER_BRANCH') {
    if (role === 'Customer') return conversation.branchName || `Chi nhánh #${conversation.branchId}`
    return conversation.customerName || 'Khách hàng'
  }
  if (conversation.conversationType === 'GROUP') {
    return conversation.groupName || conversation.name || 'Nhóm chat'
  }
  return conversation.peerName || `${conversation.peerRole || 'Người tham gia'}`
}

function getConversationSubtitle(conversation, role) {
  if (conversation.conversationType === 'CUSTOMER_BRANCH') {
    return role === 'Customer'
      ? conversation.branchCode || 'Tư vấn chi nhánh'
      : [conversation.branchName, conversation.branchCode].filter(Boolean).join(' · ')
  }
  if (conversation.conversationType === 'GROUP') {
    const count = Number(conversation.memberCount) || 0
    return count > 0 ? `Nhóm · ${count} thành viên` : 'Hội thoại nhóm'
  }
  return conversation.peerRole || 'Hội thoại trực tiếp'
}

function getConversationAvatar(conversation, role) {
  if (conversation.conversationType === 'GROUP') {
    return {
      src: null,
      name: conversation.groupName || conversation.name || 'Nhóm',
    }
  }

  const isEmployeeCustomerBranch = (
    role === 'Employee' && conversation.conversationType === 'CUSTOMER_BRANCH'
  )

  return isEmployeeCustomerBranch
    ? {
        src: conversation.customerAvatar,
        name: conversation.customerName || 'Khách hàng',
      }
    : {
        src: conversation.peerAvatar,
        name: conversation.peerName || conversation.peerRole || 'Người tham gia',
      }
}

function getContactName(contact) {
  return contact.fullName || contact.full_name || contact.email || 'Tài khoản'
}

function getMessageAuthor(message, conversation, currentUser) {
  if (String(message.senderId).toLowerCase() === String(currentUser?.id || '').toLowerCase()) {
    return 'Bạn'
  }

  if (conversation.conversationType === 'CUSTOMER_BRANCH') {
    if (currentUser?.role === 'Customer') return 'Nhân viên tư vấn'
    if (message.senderRole === 'Customer') return 'Khách hàng'
    return message.senderName || 'Nhân viên tư vấn'
  }

  return message.senderName || conversation.peerName
    || message.senderRole || 'Người tham gia'
}

export default function ChatWorkspace({ currentUser = null }) {
  const role = currentUser?.role
  const isCustomer = role === 'Customer'
  const isEmployee = role === 'Employee'
  const isManager = role === 'Manager'
  const isAdmin = role === 'Admin'
  const [branches, setBranches] = useState([])
  const [branchesLoaded, setBranchesLoaded] = useState(false)
  const [branchesLoading, setBranchesLoading] = useState(true)
  const [branchesError, setBranchesError] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [openingBranch, setOpeningBranch] = useState(false)
  const [openBranchError, setOpenBranchError] = useState('')
  const [contacts, setContacts] = useState([])
  const [contactsLoading, setContactsLoading] = useState(false)
  const [contactsError, setContactsError] = useState('')
  const [selectedContactId, setSelectedContactId] = useState('')
  const [openingContact, setOpeningContact] = useState(false)
  const [openContactError, setOpenContactError] = useState('')

  const canManageGroups = isAdmin || isManager
  const [showCreateGroup, setShowCreateGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState([])
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [createGroupError, setCreateGroupError] = useState('')

  const [showGroupMembers, setShowGroupMembers] = useState(false)
  const [groupMembers, setGroupMembers] = useState([])
  const [groupMembersLoading, setGroupMembersLoading] = useState(false)
  const [groupMembersError, setGroupMembersError] = useState('')
  const [selectedAddMemberIds, setSelectedAddMemberIds] = useState([])
  const [addingMembers, setAddingMembers] = useState(false)
  const [addMembersError, setAddMembersError] = useState('')

  const [conversations, setConversations] = useState([])
  const [conversationPage, setConversationPage] = useState(1)
  const [hasMoreConversations, setHasMoreConversations] = useState(false)
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [conversationsError, setConversationsError] = useState('')
  const conversationRequestId = useRef(0)

  const [activeConversation, setActiveConversation] = useState(null)
  const activeConversationRef = useRef(null)
  const [messageState, setMessageState] = useState({ conversationId: null, items: [] })
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [messagesError, setMessagesError] = useState('')
  const [readError, setReadError] = useState('')
  const [nextBeforeId, setNextBeforeId] = useState(null)
  const [hasMoreMessages, setHasMoreMessages] = useState(false)
  const messageRequestId = useRef(0)
  const socketRef = useRef(null)
  const socketConnectedRef = useRef(false)
  const socketWasConnectedRef = useRef(false)
  const reconnectPendingRef = useRef(false)
  const joinedConversationRef = useRef(null)
  const roomRequestId = useRef(0)
  const mountedRef = useRef(false)
  const [socketConnected, setSocketConnected] = useState(false)
  const [socketGeneration, setSocketGeneration] = useState(0)
  const [socketError, setSocketError] = useState('')
  const [readReceipts, setReadReceipts] = useState({})

  const [draft, setDraft] = useState('')
  const [retryAttempt, setRetryAttempt] = useState(null)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const sendRequestId = useRef(0)
  const [selectedImage, setSelectedImage] = useState(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState('')
  const fileInputRef = useRef(null)
  const previewUrlRef = useRef('')

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrlRef.current)
    }
    previewUrlRef.current = ''
  }, [])

  useEffect(() => revokePreviewUrl, [revokePreviewUrl])

  const clearSelectedImage = useCallback(() => {
    setSelectedImage(null)
    setImagePreviewUrl('')
    revokePreviewUrl()
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [revokePreviewUrl])

  const selectConversation = useCallback((conversation) => {
    if (String(activeConversationRef.current?.id) !== String(conversation?.id)) {
      sendRequestId.current += 1
      setSending(false)
      setDraft('')
      setRetryAttempt(null)
      setSendError('')
      clearSelectedImage()
    }
    activeConversationRef.current = conversation
    setActiveConversation(conversation)
    setSocketError('')
  }, [clearSelectedImage])

  const loadBranches = useCallback(async () => {
    setBranchesLoading(true)
    setBranchesError('')
    try {
      const response = await branchService.getPublicBranches()
      const payload = unwrapData(response)
      const list = Array.isArray(payload) ? payload : payload?.data
      if (!Array.isArray(list)) {
        throw new Error('Danh sách chi nhánh trả về không đúng định dạng.')
      }
      setBranches(list.filter((branch) => (
        Number(branch.is_active) === 1 && Number(branch.isDelete) !== 1
      )))
      setBranchesLoaded(true)
    } catch (error) {
      setBranchesError(getErrorMessage(error, 'Không thể tải danh sách chi nhánh.'))
      setBranchesLoaded(false)
    } finally {
      setBranchesLoading(false)
    }
  }, [])

  const loadContacts = useCallback(async () => {
    if (!isEmployee && !isManager && !isAdmin) return
    setContactsLoading(true)
    setContactsError('')
    try {
      const payload = unwrapData(await chatService.getContacts())
      const users = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.users)
          ? payload.users
          : []
      const eligibleContacts = users.filter((contact) => {
        if (Number(contact.isVerified ?? 1) !== 1) return false
        if (isAdmin) return contact.role === 'Manager' || contact.role === 'Employee'
        if (isManager) return contact.role === 'Admin' || contact.role === 'Employee'
        return contact.role === 'Admin' || contact.role === 'Manager'
      })
      setContacts(eligibleContacts)
    } catch (error) {
      setContactsError(getErrorMessage(error, 'Không thể tải danh sách người có thể chat.'))
    } finally {
      setContactsLoading(false)
    }
  }, [isAdmin, isEmployee, isManager])

  const loadConversations = useCallback(async (page = 1, append = false) => {
    const requestId = ++conversationRequestId.current
    setConversationsLoading(true)
    setConversationsError('')
    try {
      const result = unwrapData(await chatService.getConversations({ page, limit: PAGE_SIZE }))
      if (requestId !== conversationRequestId.current) return false
      const items = Array.isArray(result?.items) ? result.items : []
      setConversations((current) => {
        if (!append) return items
        return [...new Map([...current, ...items].map((item) => [String(item.id), item])).values()]
      })
      setConversationPage(page)
      setHasMoreConversations(Boolean(result?.hasMore))
      return true
    } catch (error) {
      if (requestId === conversationRequestId.current) {
        setConversationsError(getErrorMessage(error, 'Không thể tải danh sách hội thoại.'))
      }
      return false
    } finally {
      if (requestId === conversationRequestId.current) setConversationsLoading(false)
    }
  }, [])

  const markConversationRead = useCallback(async (conversationId) => {
    const client = socketRef.current
    let result
    if (client?.connected) {
      try {
        result = await emitChatEvent(client, CHAT_EVENTS.markRead, { conversationId })
      } catch (error) {
        if (!isChatSocketTransportError(error)) throw error
        result = await chatService.markRead(conversationId)
      }
    } else {
      result = await chatService.markRead(conversationId)
    }

    if (result?.lastReadAt) {
      setReadReceipts((current) => mergeReadReceipt(
        current,
        conversationId,
        currentUser?.id,
        result.lastReadAt
      ))
    }
    setConversations((current) => current.map((conversation) => (
      String(conversation.id) === String(conversationId)
        ? { ...conversation, unreadCount: 0 }
        : conversation
    )))
    return result
  }, [currentUser?.id])

  const leaveSocketConversation = useCallback(async (client, conversationId) => {
    try {
      return await emitChatEvent(client, CHAT_EVENTS.leave, { conversationId })
    } catch (error) {
      if (isChatSocketTransportError(error) && mountedRef.current) {
        client.disconnect()
        client.connect()
      }
      throw error
    }
  }, [])

  const loadMessages = useCallback(async (conversationId, beforeId = null) => {
    const requestId = ++messageRequestId.current
    const loadingOlderMessages = beforeId !== null
    setMessagesError('')
    setReadError('')
    if (loadingOlderMessages) setLoadingOlder(true)
    else setMessagesLoading(true)

    try {
      const result = unwrapData(await chatService.getMessages(conversationId, {
        beforeId,
        limit: PAGE_SIZE,
      }))
      if (requestId !== messageRequestId.current) return false

      const incoming = Array.isArray(result?.messages) ? result.messages : []
      setMessageState((current) => {
        const sameConversation = String(current.conversationId) === String(conversationId)
        const items = loadingOlderMessages || sameConversation
          ? mergeMessages(sameConversation ? current.items : [], incoming)
          : incoming
        return { conversationId, items }
      })
      setNextBeforeId(result?.nextBeforeId ?? null)
      setHasMoreMessages(Boolean(result?.hasMore))

      if (!loadingOlderMessages) {
        try {
          await markConversationRead(conversationId)
        } catch (error) {
          if (requestId === messageRequestId.current) {
            setReadError(getErrorMessage(error, 'Không thể cập nhật trạng thái đã đọc.'))
          }
        }
      }
      return true
    } catch (error) {
      if (requestId === messageRequestId.current) {
        setMessagesError(getErrorMessage(error, 'Không thể tải tin nhắn.'))
      }
      return false
    } finally {
      if (requestId === messageRequestId.current) {
        setMessagesLoading(false)
        setLoadingOlder(false)
      }
    }
  }, [markConversationRead])

  useEffect(() => {
    let lease
    let active = true
    try {
      lease = acquireChatSocket()
    } catch (error) {
      const errorMessage = getErrorMessage(error, 'Không thể khởi tạo kết nối Chat realtime.')
      Promise.resolve().then(() => {
        if (active) setSocketError(errorMessage)
      })
      return () => {
        active = false
      }
    }

    const client = lease.socket
    socketRef.current = client
    mountedRef.current = true

    const handleConnect = () => {
      if (socketConnectedRef.current) return
      socketConnectedRef.current = true
      reconnectPendingRef.current = socketWasConnectedRef.current
      socketWasConnectedRef.current = true
      setSocketConnected(true)
      setSocketGeneration((generation) => generation + 1)
      setSocketError('')
    }
    const handleDisconnect = () => {
      socketConnectedRef.current = false
      if (socketWasConnectedRef.current) reconnectPendingRef.current = true
      joinedConversationRef.current = null
      setSocketConnected(false)
    }
    const handleConnectError = (error) => {
      socketConnectedRef.current = false
      setSocketConnected(false)
      setSocketError(`Kết nối Chat realtime không khả dụng: ${getErrorMessage(error, 'hãy thử lại sau.')}`)
      if (error?.data?.code === 'AUTHENTICATION_FAILED') {
        const active = activeConversationRef.current
        if (active?.id) void loadMessages(active.id)
      }
    }
    const handleMessage = (message) => {
      if (!message?.conversationId) return

      const active = activeConversationRef.current
      const isActiveConversation = Boolean(
        active?.id && String(message.conversationId) === String(active.id)
      )
      const isOwnMessage = (
        String(message.senderId).toLowerCase() === String(currentUser?.id || '').toLowerCase()
      )

      let foundInList = false
      setConversations((current) => {
        const updated = current.map((conversation) => {
          if (String(conversation.id) !== String(message.conversationId)) return conversation
          foundInList = true
          const nextUnreadCount = isActiveConversation || isOwnMessage
            ? 0
            : (Number(conversation.unreadCount) || 0) + 1
          return {
            ...conversation,
            updatedAt: message.createdAt || conversation.updatedAt,
            lastMessageContent: message.content || '',
            lastMessageImageUrl: message.imageUrl || null,
            lastMessageSenderId: message.senderId || conversation.lastMessageSenderId,
            lastMessageCreatedAt: message.createdAt || conversation.lastMessageCreatedAt,
            unreadCount: nextUnreadCount,
          }
        })
        if (!foundInList) return current
        return updated.sort((first, second) => {
          const timeDifference = new Date(second.updatedAt || 0).getTime() - new Date(first.updatedAt || 0).getTime()
          return timeDifference || String(second.id).localeCompare(String(first.id))
        })
      })

      if (!foundInList && !isActiveConversation) {
        void loadConversations(1)
      }

      if (!isActiveConversation) return

      setMessageState((current) => {
        if (String(activeConversationRef.current?.id) !== String(message.conversationId)) return current
        const existing = String(current.conversationId) === String(message.conversationId)
          ? current.items
          : []
        return {
          conversationId: message.conversationId,
          items: mergeMessages(existing, [message]),
        }
      })

      if (!isOwnMessage) {
        void markConversationRead(message.conversationId).catch((error) => {
          if (mountedRef.current
            && String(activeConversationRef.current?.id) === String(message.conversationId)) {
            setReadError(getErrorMessage(error, 'Không thể cập nhật trạng thái đã đọc.'))
          }
        })
      }
    }
    const handleReadUpdated = (receipt) => {
      const active = activeConversationRef.current
      if (!active?.id || String(receipt?.conversationId) !== String(active.id)) return
      if (!receipt.readerId || !receipt.lastReadAt) return

      setReadReceipts((current) => mergeReadReceipt(
        current,
        receipt.conversationId,
        receipt.readerId,
        receipt.lastReadAt
      ))
    }

    client.on('connect', handleConnect)
    client.on('disconnect', handleDisconnect)
    client.on('connect_error', handleConnectError)
    client.on(CHAT_EVENTS.message, handleMessage)
    client.on(CHAT_EVENTS.readUpdated, handleReadUpdated)
    if (client.connected) handleConnect()

    return () => {
      active = false
      mountedRef.current = false
      socketConnectedRef.current = false
      client.off('connect', handleConnect)
      client.off('disconnect', handleDisconnect)
      client.off('connect_error', handleConnectError)
      client.off(CHAT_EVENTS.message, handleMessage)
      client.off(CHAT_EVENTS.readUpdated, handleReadUpdated)
      socketRef.current = null
      lease.release()
      socketWasConnectedRef.current = false
      reconnectPendingRef.current = false
    }
  }, [currentUser?.id, loadConversations, loadMessages, markConversationRead])

  useEffect(() => {
    const conversationId = activeConversation?.id
    const client = socketRef.current
    if (!conversationId || !client || !socketConnected) return undefined

    const requestId = ++roomRequestId.current
    const resyncAfterJoin = reconnectPendingRef.current
    reconnectPendingRef.current = false
    let cancelled = false

    const joinConversation = async () => {
      try {
        await emitChatEvent(client, CHAT_EVENTS.join, { conversationId })
        const conversationIsNoLongerActive = (
          String(activeConversationRef.current?.id) !== String(conversationId)
        )
        if (cancelled || requestId !== roomRequestId.current || conversationIsNoLongerActive) {
          if (conversationIsNoLongerActive && client.connected) {
            try {
              await leaveSocketConversation(client, conversationId)
            } catch (leaveError) {
              if (mountedRef.current) {
                setSocketError(getErrorMessage(leaveError, 'Không thể dọn phòng hội thoại trước đó.'))
              }
            }
          }
          return
        }

        joinedConversationRef.current = String(conversationId)
        setSocketError('')
        if (resyncAfterJoin) await loadMessages(conversationId)
      } catch (error) {
        if (cancelled || requestId !== roomRequestId.current) return
        setSocketError(getErrorMessage(error, 'Không thể tham gia hội thoại realtime.'))
        if (isChatSocketTransportError(error)) reconnectPendingRef.current = true
      }
    }

    void joinConversation()
    return () => {
      cancelled = true
      if (roomRequestId.current === requestId) roomRequestId.current += 1
      if (String(joinedConversationRef.current) !== String(conversationId)) return

      joinedConversationRef.current = null
      if (client.connected) {
        void leaveSocketConversation(client, conversationId).catch((error) => {
          if (mountedRef.current) {
            setSocketError(getErrorMessage(error, 'Không thể rời hội thoại realtime.'))
          }
        })
      }
    }
  }, [activeConversation?.id, leaveSocketConversation, loadMessages, socketConnected, socketGeneration])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (isCustomer || isEmployee) loadBranches()
      loadContacts()
      loadConversations()
    })
    return () => {
      active = false
      conversationRequestId.current += 1
      messageRequestId.current += 1
    }
  }, [isCustomer, isEmployee, loadBranches, loadContacts, loadConversations])

  useEffect(() => {
    if (!activeConversation?.id) return
    let active = true
    Promise.resolve().then(() => {
      if (active) loadMessages(activeConversation.id)
    })
    return () => {
      active = false
    }
  }, [activeConversation?.id, loadMessages])

  const activeMessages = String(messageState.conversationId) === String(activeConversation?.id)
    ? messageState.items
    : []
  const peerReadAt = Object.entries(readReceipts[String(activeConversation?.id)] || {})
    .filter(([readerId]) => String(readerId) !== String(currentUser?.id))
    .map(([, lastReadAt]) => lastReadAt)
    .sort((first, second) => Date.parse(second) - Date.parse(first))[0]
  const activeBranchIsUnavailable = useMemo(() => (
    branchesLoaded
    && (isCustomer || isEmployee)
    && activeConversation?.conversationType === 'CUSTOMER_BRANCH'
    && !branches.some((branch) => Number(branch.id) === Number(activeConversation.branchId))
  ), [activeConversation, branches, branchesLoaded, isCustomer, isEmployee])
  const normalizedDraft = draft.trim()
  const isDraftTooLong = normalizedDraft.length > 2000
  const canSend = (Boolean(normalizedDraft) || Boolean(selectedImage))
    && !isDraftTooLong && !sending && !activeBranchIsUnavailable
  const retryingSameMessage = String(retryAttempt?.conversationId) === String(activeConversation?.id)
    && retryAttempt?.content === normalizedDraft
    && Boolean(retryAttempt?.imageFile) === Boolean(selectedImage)

  const handleOpenBranch = async (event) => {
    event.preventDefault()
    if (!selectedBranchId || openingBranch) return
    const branch = branches.find((item) => Number(item.id) === Number(selectedBranchId))
    if (!branch) return

    setOpeningBranch(true)
    setOpenBranchError('')
    setSendError('')
    try {
      const result = unwrapData(await chatService.openBranchConversation(Number(selectedBranchId)))
      const conversation = {
        ...result.conversation,
        branchName: branch.name,
        branchCode: branch.code,
      }
      selectConversation(conversation)
      await loadConversations(1)
    } catch (error) {
      setOpenBranchError(getErrorMessage(error, 'Không thể mở hội thoại với chi nhánh.'))
    } finally {
      setOpeningBranch(false)
    }
  }

  const handleOpenDirectConversation = async (event) => {
    event.preventDefault()
    if (!selectedContactId || openingContact) return
    const contact = contacts.find((item) => String(item.id) === String(selectedContactId))
    if (!contact) return

    setOpeningContact(true)
    setOpenContactError('')
    try {
      const result = unwrapData(await chatService.openDirectConversation(contact.id))
      selectConversation({
        ...result.conversation,
        peerUserId: contact.id,
        peerName: getContactName(contact),
        peerRole: contact.role,
      })
      await loadConversations(1)
    } catch (error) {
      setOpenContactError(getErrorMessage(error, 'Không thể mở hội thoại trực tiếp.'))
    } finally {
      setOpeningContact(false)
    }
  }

  const loadGroupMembers = useCallback(async (conversationId) => {
    if (!conversationId) return
    setGroupMembersLoading(true)
    setGroupMembersError('')
    try {
      const result = unwrapData(await chatService.getGroupMembers(conversationId))
      setGroupMembers(Array.isArray(result?.members) ? result.members : [])
    } catch (error) {
      setGroupMembersError(getErrorMessage(error, 'Không thể tải danh sách thành viên nhóm.'))
    } finally {
      setGroupMembersLoading(false)
    }
  }, [])

  const toggleGroupMember = (memberId) => {
    const normalized = String(memberId)
    setSelectedGroupMemberIds((current) => (
      current.includes(normalized)
        ? current.filter((id) => id !== normalized)
        : [...current, normalized]
    ))
  }

  const toggleAddMember = (memberId) => {
    const normalized = String(memberId)
    setSelectedAddMemberIds((current) => (
      current.includes(normalized)
        ? current.filter((id) => id !== normalized)
        : [...current, normalized]
    ))
  }

  const handleCreateGroup = async (event) => {
    event.preventDefault()
    const trimmedName = groupName.trim()
    if (!trimmedName || selectedGroupMemberIds.length === 0 || creatingGroup) return

    setCreatingGroup(true)
    setCreateGroupError('')
    try {
      const result = unwrapData(await chatService.createGroupConversation({
        name: trimmedName,
        memberIds: selectedGroupMemberIds,
      }))
      const createdConversation = result?.conversation
      setShowCreateGroup(false)
      setGroupName('')
      setSelectedGroupMemberIds([])
      if (createdConversation) {
        selectConversation(createdConversation)
        setGroupMembers(Array.isArray(result?.members) ? result.members : [])
      }
      await loadConversations(1)
    } catch (error) {
      setCreateGroupError(getErrorMessage(error, 'Không thể tạo nhóm chat.'))
    } finally {
      setCreatingGroup(false)
    }
  }

  const handleToggleGroupMembers = async () => {
    const nextOpen = !showGroupMembers
    setShowGroupMembers(nextOpen)
    setAddMembersError('')
    setSelectedAddMemberIds([])
    if (nextOpen && activeConversation?.id) {
      await loadGroupMembers(activeConversation.id)
    }
  }

  const handleAddGroupMembers = async (event) => {
    event.preventDefault()
    if (!activeConversation?.id || selectedAddMemberIds.length === 0 || addingMembers) return

    setAddingMembers(true)
    setAddMembersError('')
    try {
      const result = unwrapData(await chatService.addGroupMembers(
        activeConversation.id,
        selectedAddMemberIds
      ))
      const updatedMembers = Array.isArray(result?.members) ? result.members : []
      setGroupMembers(updatedMembers)
      setSelectedAddMemberIds([])
      setActiveConversation((current) => (
        current && String(current.id) === String(activeConversation.id)
          ? { ...current, memberCount: updatedMembers.length }
          : current
      ))
      setConversations((current) => current.map((conv) => (
        String(conv.id) === String(activeConversation.id)
          ? { ...conv, memberCount: updatedMembers.length }
          : conv
      )))
    } catch (error) {
      setAddMembersError(getErrorMessage(error, 'Không thể thêm thành viên vào nhóm.'))
    } finally {
      setAddingMembers(false)
    }
  }

  const handleSend = async (event) => {
    event.preventDefault()
    if (!activeConversation || !canSend) return

    const requestConversationId = activeConversation.id
    const requestId = ++sendRequestId.current
    let attempt
    try {
      attempt = retryingSameMessage
        ? retryAttempt
        : {
          conversationId: requestConversationId,
          content: normalizedDraft,
          clientMessageId: createClientMessageId(),
          imageFile: selectedImage || null,
        }
    } catch (error) {
      setSendError(getErrorMessage(error, 'Không thể tạo mã tin nhắn an toàn.'))
      return
    }
    setRetryAttempt(attempt)
    setSending(true)
    setSendError('')
    try {
      const client = socketRef.current
      let result
      if (attempt.imageFile) {
        result = unwrapData(await chatService.sendMessage(requestConversationId, {
          content: attempt.content,
          clientMessageId: attempt.clientMessageId,
          imageFile: attempt.imageFile,
        }))
      } else if (client?.connected) {
        try {
          result = await emitChatEvent(client, CHAT_EVENTS.sendMessage, {
            conversationId: requestConversationId,
            content: attempt.content,
            clientMessageId: attempt.clientMessageId,
          })
        } catch (error) {
          if (!isChatSocketTransportError(error)) throw error
          result = unwrapData(await chatService.sendMessage(requestConversationId, {
            content: attempt.content,
            clientMessageId: attempt.clientMessageId,
          }))
        }
      } else {
        result = unwrapData(await chatService.sendMessage(requestConversationId, {
          content: attempt.content,
          clientMessageId: attempt.clientMessageId,
        }))
      }

      if (sendRequestId.current === requestId
        && String(activeConversationRef.current?.id) === String(requestConversationId)) {
        setMessageState((current) => {
          const existing = String(current.conversationId) === String(requestConversationId)
            ? current.items
            : []
          return {
            conversationId: requestConversationId,
            items: mergeMessages(existing, [result.message]),
          }
        })
        setDraft('')
        setRetryAttempt(null)
        setSendError('')
        clearSelectedImage()
      }
      await loadConversations(1)
    } catch (error) {
      if (sendRequestId.current !== requestId
        || String(activeConversationRef.current?.id) !== String(requestConversationId)) return
      setDraft(attempt.content)
      setRetryAttempt(attempt)
      const code = error?.response?.data?.code || error?.code
      setSendError(code === 'CHAT_BRANCH_INACTIVE'
        ? 'Chi nhánh hiện không hoạt động. Bạn vẫn có thể xem lịch sử hội thoại.'
        : getErrorMessage(error, 'Không thể gửi tin nhắn. Hãy thử lại.'))
    } finally {
      if (sendRequestId.current === requestId) setSending(false)
    }
  }

  const handleDraftChange = (event) => {
    setDraft(event.target.value)
    setSendError('')
  }

  const handleImageSelect = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const validationError = validateImageFile(file)
    if (validationError) {
      setSendError(validationError)
      clearSelectedImage()
      return
    }
    setSendError('')
    revokePreviewUrl()
    const previewUrl = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''
    previewUrlRef.current = previewUrl
    setImagePreviewUrl(previewUrl)
    setSelectedImage(file)
  }

  return (
    <section className="customer-chat-page" aria-labelledby="customer-chat-title">
      <header className="customer-chat-heading">
        <div>
          <h1 id="customer-chat-title">{isCustomer ? 'Trò chuyện với chúng tôi' : 'Trò chuyện'}</h1>
          {isCustomer && <p>Chọn chi nhánh để bắt đầu hoặc mở lại cuộc trò chuyện trước đây.</p>}
        </div>
      </header>

      <div className="customer-chat-workspace">
        <aside className="customer-chat-sidebar" aria-label="Danh sách hội thoại">
          <div className="customer-chat-sidebar-title">
            <h2>Hãy lịch sự khi trò chuyện nhé</h2>
            {canManageGroups && (
              <button
                type="button"
                className="customer-chat-group-trigger"
                onClick={() => {
                  setCreateGroupError('')
                  setShowCreateGroup(true)
                }}
              >
                + Tạo nhóm
              </button>
            )}
          </div>

          {conversationsError && (
            <div className="customer-chat-error" role="alert">
              <p>{conversationsError}</p>
              <button type="button" onClick={() => loadConversations(1)}>Thử lại</button>
            </div>
          )}

          {conversations.length === 0 && conversationsLoading ? (
            <p className="customer-chat-muted" role="status">Đang tải hội thoại...</p>
          ) : conversations.length === 0 && !conversationsError ? (
            <p className="customer-chat-empty">Bạn chưa có hội thoại nào.</p>
          ) : (
            <ul className="customer-chat-conversation-list">
              {conversations.map((conversation) => {
                const avatar = isCustomer ? null : getConversationAvatar(conversation, role)
                const unreadCount = Number(conversation.unreadCount) || 0
                const hasUnread = unreadCount > 0
                const isActive = String(activeConversation?.id) === String(conversation.id)
                const lastMessagePreview = conversation.lastMessageContent
                  ? conversation.lastMessageContent
                  : conversation.lastMessageImageUrl
                    ? 'Đã gửi một hình ảnh'
                    : ''
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      className={`customer-chat-conversation${isActive ? ' is-active' : ''}${hasUnread ? ' is-unread' : ''}`}
                      onClick={() => {
                        setSendError('')
                        selectConversation(conversation)
                      }}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      {avatar && (
                        <Avatar
                          src={avatar.src}
                          name={avatar.name}
                          alt=""
                          size={34}
                          className="customer-chat-conversation-avatar"
                        />
                      )}
                      <span className="customer-chat-conversation-copy">
                        <strong>{getConversationTitle(conversation, role)}</strong>
                        <small>{getConversationSubtitle(conversation, role)}</small>
                        {lastMessagePreview && (
                          <span className="customer-chat-conversation-preview">{lastMessagePreview}</span>
                        )}
                      </span>
                      <span className="customer-chat-conversation-meta">
                        <span className="customer-chat-conversation-date">{formatMessageTime(conversation.updatedAt)}</span>
                        {hasUnread && (
                          <span
                            className="customer-chat-conversation-unread-badge"
                            aria-label={`${unreadCount} tin nhắn chưa đọc`}
                          >
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {hasMoreConversations && (
            <button
              type="button"
              className="customer-chat-secondary-button customer-chat-load-more"
              disabled={conversationsLoading}
              onClick={() => loadConversations(conversationPage + 1, true)}
            >
              {conversationsLoading ? 'Đang tải...' : 'Tải thêm hội thoại'}
            </button>
          )}

          {isCustomer && <form className="customer-chat-branch-picker" onSubmit={handleOpenBranch}>
            <label htmlFor="customer-chat-branch">Bắt đầu với chi nhánh</label>
            {branchesLoading ? (
              <p className="customer-chat-muted" role="status">Đang tải chi nhánh...</p>
            ) : branchesError ? (
              <div className="customer-chat-error" role="alert">
                <p>{branchesError}</p>
                <button type="button" onClick={loadBranches}>Thử lại</button>
              </div>
            ) : branches.length === 0 ? (
              <p className="customer-chat-empty">Hiện không có chi nhánh đang hoạt động.</p>
            ) : (
              <>
                <select
                  id="customer-chat-branch"
                  value={selectedBranchId}
                  onChange={(event) => setSelectedBranchId(event.target.value)}
                  disabled={openingBranch}
                >
                  <option value="">-- Chọn chi nhánh --</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} ({branch.code})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="customer-chat-primary-button"
                  disabled={!selectedBranchId || openingBranch}
                >
                  {openingBranch ? 'Đang mở...' : 'Bắt đầu tư vấn'}
                </button>
              </>
            )}
            {openBranchError && <p className="customer-chat-inline-error" role="alert">{openBranchError}</p>}
          </form>}

          {(isEmployee || isManager || isAdmin) && (
            <form className="customer-chat-branch-picker" onSubmit={handleOpenDirectConversation}>
              <label className="customer-chat-sr-only" htmlFor="chat-contact">
                {isEmployee
                  ? 'Chat với Manager cùng chi nhánh'
                  : isManager
                    ? 'Chat với Employee cùng chi nhánh hoặc Admin'
                    : 'Chat với Manager'}
              </label>
              {contactsLoading ? (
                <p className="customer-chat-muted" role="status">Đang tải danh sách...</p>
              ) : contactsError ? (
                <div className="customer-chat-error" role="alert">
                  <p>{contactsError}</p>
                  <button type="button" onClick={loadContacts}>Thử lại</button>
                </div>
              ) : contacts.length === 0 ? (
                <p className="customer-chat-empty">Hiện không có người phù hợp để bắt đầu hội thoại.</p>
              ) : (
                <>
                  <select
                    id="chat-contact"
                    value={selectedContactId}
                    onChange={(event) => setSelectedContactId(event.target.value)}
                    disabled={openingContact}
                  >
                    <option value="">-- Chọn người nhận --</option>
                    {contacts.map((contact) => (
                      <option key={contact.id} value={contact.id}>
                        {getContactName(contact)} ({contact.role})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="customer-chat-primary-button"
                    disabled={!selectedContactId || openingContact}
                  >
                    {openingContact ? 'Đang mở...' : 'Bắt đầu chat'}
                  </button>
                </>
              )}
              {openContactError && <p className="customer-chat-inline-error" role="alert">{openContactError}</p>}
            </form>
          )}
        </aside>

        <section className="customer-chat-thread" aria-label="Nội dung hội thoại">
          {activeConversation ? (
            <>
              <header className="customer-chat-thread-header">
                <div>
                  <h2>{getConversationTitle(activeConversation, role)}</h2>
                  <p>{getConversationSubtitle(activeConversation, role)}</p>
                  {peerReadAt && (
                    <p className="customer-chat-muted" role="status">
                      Thành viên đã đọc lúc {formatMessageTime(peerReadAt)}
                    </p>
                  )}
                </div>
                {activeConversation.conversationType === 'GROUP' && (
                  <div className="customer-chat-thread-actions">
                    <button
                      type="button"
                      className="customer-chat-group-trigger"
                      onClick={handleToggleGroupMembers}
                    >
                      {showGroupMembers ? 'Ẩn thành viên' : 'Thành viên'}
                    </button>
                  </div>
                )}
              </header>

              {activeConversation.conversationType === 'GROUP' && showGroupMembers && (
                <div className="customer-chat-group-panel">
                  <h3>Thành viên nhóm ({groupMembers.length})</h3>
                  {groupMembersLoading ? (
                    <p className="customer-chat-muted" role="status">Đang tải thành viên...</p>
                  ) : groupMembersError ? (
                    <p className="customer-chat-inline-error" role="alert">{groupMembersError}</p>
                  ) : (
                    <ul className="customer-chat-group-member-list">
                      {groupMembers.map((member) => (
                        <li key={member.id} className="customer-chat-group-member-chip">
                          <span>{member.fullName || 'Tài khoản'}</span>
                          <small>({member.role})</small>
                        </li>
                      ))}
                    </ul>
                  )}

                  {canManageGroups && (() => {
                    const existingIds = new Set(groupMembers.map((member) => String(member.id).toLowerCase()))
                    const addableContacts = contacts.filter((contact) => (
                      !existingIds.has(String(contact.id).toLowerCase())
                    ))
                    return (
                      <form onSubmit={handleAddGroupMembers}>
                        <h3>Thêm thành viên</h3>
                        {addableContacts.length === 0 ? (
                          <p className="customer-chat-muted">Tất cả người phù hợp đã ở trong nhóm.</p>
                        ) : (
                          <>
                            <div className="customer-chat-checklist">
                              {addableContacts.map((contact) => (
                                <label key={contact.id}>
                                  <input
                                    type="checkbox"
                                    checked={selectedAddMemberIds.includes(String(contact.id))}
                                    onChange={() => toggleAddMember(contact.id)}
                                    disabled={addingMembers}
                                  />
                                  <span>{getContactName(contact)}</span>
                                  <small>{contact.role}</small>
                                </label>
                              ))}
                            </div>
                            <button
                              type="submit"
                              className="customer-chat-primary-button"
                              style={{ marginTop: 8 }}
                              disabled={selectedAddMemberIds.length === 0 || addingMembers}
                            >
                              {addingMembers ? 'Đang thêm...' : 'Thêm vào nhóm'}
                            </button>
                          </>
                        )}
                        {addMembersError && (
                          <p className="customer-chat-inline-error" role="alert">{addMembersError}</p>
                        )}
                      </form>
                    )
                  })()}
                </div>
              )}

              {activeBranchIsUnavailable && (
                <p className="customer-chat-inactive-note" role="status">
                  Chi nhánh không còn hoạt động. Bạn có thể xem lịch sử nhưng không gửi tin mới.
                </p>
              )}
              {socketError && <p className="customer-chat-inline-error" role="status">{socketError}</p>}
              {readError && <p className="customer-chat-inline-error" role="alert">{readError}</p>}

              <div className="customer-chat-messages" aria-live="polite">
                {messagesError && (
                  <div className="customer-chat-error" role="alert">
                    <p>{messagesError}</p>
                    <button type="button" onClick={() => loadMessages(activeConversation.id)}>Thử lại</button>
                  </div>
                )}
                {hasMoreMessages && (
                  <button
                    type="button"
                    className="customer-chat-secondary-button customer-chat-older-button"
                    disabled={loadingOlder || !nextBeforeId}
                    onClick={() => loadMessages(activeConversation.id, nextBeforeId)}
                  >
                    {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
                  </button>
                )}
                {messagesLoading && activeMessages.length === 0 ? (
                  <p className="customer-chat-muted" role="status">Đang tải tin nhắn...</p>
                ) : activeMessages.length === 0 ? (
                  <p className="customer-chat-empty customer-chat-message-empty">
                    {isCustomer ? 'Hãy gửi câu hỏi đầu tiên cho chi nhánh.' : 'Chưa có tin nhắn trong hội thoại này.'}
                  </p>
                ) : (
                  activeMessages.map((message) => {
                    const isOwnMessage = String(message.senderId).toLowerCase()
                      === String(currentUser?.id || '').toLowerCase()
                    return (
                      <article
                        key={message.id}
                        className={`customer-chat-message${isOwnMessage ? ' is-own' : ' is-staff'}`}
                      >
                        <span className="customer-chat-message-author">
                          {getMessageAuthor(message, activeConversation, currentUser)}
                        </span>
                        {message.imageUrl && (
                          <a
                            className="customer-chat-message-image-link"
                            href={message.imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <img
                              className="customer-chat-message-image"
                              src={message.imageUrl}
                              alt="Ảnh đính kèm trong tin nhắn"
                              loading="lazy"
                            />
                          </a>
                        )}
                        {Boolean(message.content) && <p>{message.content}</p>}
                        <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                      </article>
                    )
                  })
                )}
              </div>

              <form className="customer-chat-composer" onSubmit={handleSend}>
                {sendError && <p className="customer-chat-inline-error" role="alert">{sendError}</p>}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={handleImageSelect}
                />
                {selectedImage && (
                  <div className="customer-chat-image-preview">
                    {imagePreviewUrl && (
                      <img
                        className="customer-chat-image-preview-thumb"
                        src={imagePreviewUrl}
                        alt="Xem trước ảnh đính kèm"
                      />
                    )}
                    <span
                      className="customer-chat-image-preview-name"
                      title={selectedImage.name}
                    >
                      {selectedImage.name}
                    </span>
                    <button
                      type="button"
                      className="customer-chat-image-preview-remove"
                      aria-label="Xóa ảnh đính kèm"
                      onClick={clearSelectedImage}
                    >
                      ×
                    </button>
                  </div>
                )}
                <label className="customer-chat-sr-only" htmlFor="customer-chat-message">Nội dung tin nhắn</label>
                <textarea
                  id="customer-chat-message"
                  value={draft}
                  onChange={handleDraftChange}
                  placeholder={activeBranchIsUnavailable
                    ? 'Chi nhánh hiện không nhận tin nhắn mới'
                    : isCustomer
                      ? 'Nhập nội dung cần tư vấn...'
                      : 'Nhập nội dung tin nhắn...'}
                  rows={3}
                  disabled={activeBranchIsUnavailable || sending}
                />
                <div className="customer-chat-composer-footer">
                  <button
                    type="button"
                    className="customer-chat-attach-button"
                    aria-label="Đính kèm ảnh"
                    title="Đính kèm ảnh"
                    disabled={sending || activeBranchIsUnavailable}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <MaterialCommunityIcon name="image-outline" size={18} />
                  </button>
                  <span className={isDraftTooLong ? 'is-invalid' : ''}>
                    {normalizedDraft.length}/2000
                  </span>
                  <button
                    type="submit"
                    className="customer-chat-primary-button"
                    disabled={!canSend}
                  >
                    {sending ? 'Đang gửi...' : retryingSameMessage ? 'Thử gửi lại' : 'Gửi tin nhắn'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="customer-chat-welcome">
              <span className="customer-chat-welcome-icon" aria-hidden="true">
                <MaterialCommunityIcon name="message" size={32} />
              </span>
              <h2>Chúc ngày mới vui vẻ</h2>
            </div>
          )}
        </section>
      </div>

      {canManageGroups && showCreateGroup && (
        <div
          className="customer-chat-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-group-modal-title"
        >
          <form className="customer-chat-modal" onSubmit={handleCreateGroup}>
            <h3 id="create-group-modal-title">Tạo nhóm chat mới</h3>
            <label htmlFor="chat-group-name">Tên nhóm</label>
            <input
              id="chat-group-name"
              type="text"
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="Ví dụ: Nhóm điều phối chi nhánh"
              maxLength={120}
              disabled={creatingGroup}
              required
            />
            <label>
              {isAdmin
                ? 'Chọn thành viên (Manager / Employee)'
                : 'Chọn thành viên (Admin / Employee)'}
            </label>
            {contacts.length === 0 ? (
              <p className="customer-chat-muted">Không có người dùng phù hợp để thêm vào nhóm.</p>
            ) : (
              <div className="customer-chat-checklist">
                {contacts.map((contact) => (
                  <label key={contact.id}>
                    <input
                      type="checkbox"
                      checked={selectedGroupMemberIds.includes(String(contact.id))}
                      onChange={() => toggleGroupMember(contact.id)}
                      disabled={creatingGroup}
                    />
                    <span>{getContactName(contact)}</span>
                    <small>{contact.role}</small>
                  </label>
                ))}
              </div>
            )}
            {createGroupError && (
              <p className="customer-chat-inline-error" role="alert">{createGroupError}</p>
            )}
            <div className="customer-chat-modal-actions">
              <button
                type="button"
                className="customer-chat-secondary-button"
                disabled={creatingGroup}
                onClick={() => {
                  setShowCreateGroup(false)
                  setCreateGroupError('')
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="customer-chat-primary-button"
                disabled={!groupName.trim() || selectedGroupMemberIds.length === 0 || creatingGroup}
              >
                {creatingGroup ? 'Đang tạo...' : 'Tạo nhóm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
