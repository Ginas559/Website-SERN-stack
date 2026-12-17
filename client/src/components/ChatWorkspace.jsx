import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import branchService from '../services/branchService'
import chatService, { createClientMessageId } from '../services/chatService'
import userService from '../services/userService'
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
  const messagesById = new Map()
  for (const message of [...existing, ...incoming]) {
    messagesById.set(String(message.id), message)
  }
  return [...messagesById.values()].sort((first, second) => Number(first.id) - Number(second.id))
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
    return conversation.customerName || conversation.customerUsername || 'Khách hàng'
  }
  return conversation.peerName || conversation.peerUsername || `${conversation.peerRole || 'Người tham gia'}`
}

function getConversationSubtitle(conversation, role) {
  if (conversation.conversationType === 'CUSTOMER_BRANCH') {
    return role === 'Customer'
      ? conversation.branchCode || 'Tư vấn chi nhánh'
      : [conversation.branchName, conversation.branchCode].filter(Boolean).join(' · ')
  }
  return conversation.peerRole || 'Hội thoại trực tiếp'
}

function getContactName(contact) {
  return contact.fullName || contact.full_name || contact.username || contact.email || 'Tài khoản'
}

function getMessageAuthor(message, conversation, currentUser) {
  if (String(message.senderId).toLowerCase() === String(currentUser?.id || '').toLowerCase()) {
    return 'Bạn'
  }

  if (conversation.conversationType === 'CUSTOMER_BRANCH') {
    if (currentUser?.role === 'Customer') return 'Nhân viên tư vấn'
    if (message.senderRole === 'Customer') return 'Khách hàng'
    return message.senderName || message.senderUsername || 'Nhân viên tư vấn'
  }

  return message.senderName || message.senderUsername || conversation.peerName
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

  const [conversations, setConversations] = useState([])
  const [conversationPage, setConversationPage] = useState(1)
  const [hasMoreConversations, setHasMoreConversations] = useState(false)
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [conversationsError, setConversationsError] = useState('')
  const conversationRequestId = useRef(0)

  const [activeConversation, setActiveConversation] = useState(null)
  const [messageState, setMessageState] = useState({ conversationId: null, items: [] })
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [messagesError, setMessagesError] = useState('')
  const [readError, setReadError] = useState('')
  const [nextBeforeId, setNextBeforeId] = useState(null)
  const [hasMoreMessages, setHasMoreMessages] = useState(false)
  const messageRequestId = useRef(0)

  const [draft, setDraft] = useState('')
  const [retryAttempt, setRetryAttempt] = useState(null)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')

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
      let payload
      if (isEmployee) {
        payload = unwrapData(await chatService.getBranchManagers())
      } else if (isManager) {
        const [staffResponse, adminsResponse] = await Promise.all([
          userService.getManagerStaff({ page: 1, limit: 100 }),
          chatService.getChatAdmins(),
        ])
        const staffPayload = unwrapData(staffResponse)
        const adminsPayload = unwrapData(adminsResponse)
        payload = {
          items: [
            ...(Array.isArray(staffPayload?.users) ? staffPayload.users : []),
            ...(Array.isArray(adminsPayload?.items) ? adminsPayload.items : []),
          ],
        }
      } else {
        payload = unwrapData(await userService.getAdminUsers({
          role: 'Manager',
          isDelete: 0,
          isVerified: 1,
          page: 1,
          limit: 100,
          sortBy: 'full_name',
          sortOrder: 'ASC',
        }))
      }

      const users = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.users)
          ? payload.users
          : []
      const eligibleContacts = users.filter((contact) => {
        if (isEmployee || isAdmin) return contact.role === 'Manager' && Number(contact.isVerified ?? 1) === 1
        return (contact.role === 'Employee' || contact.role === 'Admin')
          && Number(contact.isVerified ?? 1) === 1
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
          await chatService.markRead(conversationId)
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
  }, [])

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
  const activeBranchIsUnavailable = useMemo(() => (
    branchesLoaded
    && (isCustomer || isEmployee)
    && activeConversation?.conversationType === 'CUSTOMER_BRANCH'
    && !branches.some((branch) => Number(branch.id) === Number(activeConversation.branchId))
  ), [activeConversation, branches, branchesLoaded, isCustomer, isEmployee])
  const normalizedDraft = draft.trim()
  const isDraftTooLong = normalizedDraft.length > 2000
  const retryingSameMessage = retryAttempt?.content === normalizedDraft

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
      setActiveConversation(conversation)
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
      setActiveConversation({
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

  const handleSend = async (event) => {
    event.preventDefault()
    if (!activeConversation || !normalizedDraft || isDraftTooLong || sending || activeBranchIsUnavailable) return

    let attempt
    try {
      attempt = retryingSameMessage
        ? retryAttempt
        : { content: normalizedDraft, clientMessageId: createClientMessageId() }
    } catch (error) {
      setSendError(getErrorMessage(error, 'Không thể tạo mã tin nhắn an toàn.'))
      return
    }
    setRetryAttempt(attempt)
    setSending(true)
    setSendError('')
    try {
      const result = unwrapData(await chatService.sendMessage(activeConversation.id, attempt))
      setMessageState((current) => {
        const existing = String(current.conversationId) === String(activeConversation.id)
          ? current.items
          : []
        return {
          conversationId: activeConversation.id,
          items: mergeMessages(existing, [result.message]),
        }
      })
      setDraft('')
      setRetryAttempt(null)
      await loadConversations(1)
    } catch (error) {
      const code = error?.response?.data?.code
      setSendError(code === 'CHAT_BRANCH_INACTIVE'
        ? 'Chi nhánh hiện không hoạt động. Bạn vẫn có thể xem lịch sử hội thoại.'
        : getErrorMessage(error, 'Không thể gửi tin nhắn. Hãy thử lại.'))
    } finally {
      setSending(false)
    }
  }

  const handleDraftChange = (event) => {
    setDraft(event.target.value)
    setSendError('')
  }

  return (
    <section className="customer-chat-page" aria-labelledby="customer-chat-title">
      <header className="customer-chat-heading">
        <div>
          <p className="customer-chat-eyebrow">BOOKSTORE · CHAT</p>
          <h1 id="customer-chat-title">{isCustomer ? 'Trò chuyện với chúng tôi' : 'Hộp thư hội thoại'}</h1>
          <p>
            {isCustomer
              ? 'Chọn chi nhánh để bắt đầu hoặc mở lại cuộc trò chuyện trước đây.'
              : 'Xem và trả lời các hội thoại bạn được phép truy cập.'}
          </p>
        </div>
        <MaterialCommunityIcon name="message" size={28} className="customer-chat-heading-icon" />
      </header>

      <div className="customer-chat-workspace">
        <aside className="customer-chat-sidebar" aria-label="Danh sách hội thoại">
          <div className="customer-chat-sidebar-title">
            <h2>Hội thoại</h2>
            <button
              type="button"
              className="customer-chat-text-button"
              onClick={() => loadConversations(1)}
              disabled={conversationsLoading}
            >
              Làm mới
            </button>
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
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <button
                    type="button"
                    className={`customer-chat-conversation${String(activeConversation?.id) === String(conversation.id) ? ' is-active' : ''}`}
                    onClick={() => {
                      setSendError('')
                      setActiveConversation(conversation)
                    }}
                    aria-current={String(activeConversation?.id) === String(conversation.id) ? 'true' : undefined}
                  >
                    <span className="customer-chat-conversation-icon" aria-hidden="true">
                      <MaterialCommunityIcon name="store-marker-outline" size={17} />
                    </span>
                    <span className="customer-chat-conversation-copy">
                      <strong>{getConversationTitle(conversation, role)}</strong>
                      <small>{getConversationSubtitle(conversation, role)}</small>
                    </span>
                    <span className="customer-chat-conversation-date">{formatMessageTime(conversation.updatedAt)}</span>
                  </button>
                </li>
              ))}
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
              <label htmlFor="chat-contact">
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
                </div>
                <button
                  type="button"
                  className="customer-chat-text-button"
                  onClick={() => loadMessages(activeConversation.id)}
                  disabled={messagesLoading}
                  aria-label="Làm mới tin nhắn"
                >
                  Làm mới
                </button>
              </header>

              {activeBranchIsUnavailable && (
                <p className="customer-chat-inactive-note" role="status">
                  Chi nhánh không còn hoạt động. Bạn có thể xem lịch sử nhưng không gửi tin mới.
                </p>
              )}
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
                        <p>{message.content}</p>
                        <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                      </article>
                    )
                  })
                )}
              </div>

              <form className="customer-chat-composer" onSubmit={handleSend}>
                {sendError && <p className="customer-chat-inline-error" role="alert">{sendError}</p>}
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
                  <span className={isDraftTooLong ? 'is-invalid' : ''}>
                    {normalizedDraft.length}/2000 ký tự sau khi bỏ khoảng trắng đầu/cuối
                  </span>
                  <button
                    type="submit"
                    className="customer-chat-primary-button"
                    disabled={!normalizedDraft || isDraftTooLong || sending || activeBranchIsUnavailable}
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
              <h2>Chúng tôi sẵn sàng hỗ trợ</h2>
              <p>Chọn hội thoại cũ hoặc một chi nhánh để bắt đầu tư vấn.</p>
            </div>
          )}
        </section>
      </div>
    </section>
  )
}
