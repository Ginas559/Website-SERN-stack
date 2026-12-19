import { useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { MaterialCommunityIcon } from './common/Icons'
import { formatRelativeTime } from '../utils/relativeTime'
import {
  fetchNotifications,
  markAllAsRead,
  markAsRead,
} from '../store/slices/notificationSlice'
import './NotificationBell.css'

const NOTIFICATION_ROLES = ['Customer', 'Employee', 'Manager', 'Admin']
const PAGE_LIMIT = 10

const CATEGORY_LABELS = {
  ORDER: 'Đơn hàng',
  CHAT: 'Tin nhắn',
}

const ORDER_STATUS_VISUALS = {
  shipping: { icon: 'truck-delivery', tone: 'shipping' },
  delivered: { icon: 'check-circle-outline', tone: 'success' },
  completed: { icon: 'check-circle-outline', tone: 'success' },
  cancelled: { icon: 'close-circle-outline', tone: 'danger' },
}

const DEFAULT_ORDER_VISUAL = { icon: 'package-variant-closed', tone: 'neutral' }
const CHAT_VISUAL = { icon: 'message', tone: 'chat' }

function resolveVisual(item) {
  if (item.category === 'CHAT') return CHAT_VISUAL
  const statusKey = String(item.metadata?.status ?? '').trim().toLowerCase()
  return ORDER_STATUS_VISUALS[statusKey] || DEFAULT_ORDER_VISUAL
}

function resolveRoute(item) {
  const route = item.metadata?.route
  if (route && route.tab) return route
  return item.category === 'CHAT' ? { tab: 'chat' } : { tab: 'orders' }
}

function formatBadge(unreadCount) {
  if (!(unreadCount > 0)) return null
  return unreadCount > 99 ? '99+' : String(unreadCount)
}

export default function NotificationBell({ user, navigateTo }) {
  const dispatch = useDispatch()
  const notifications = useSelector((state) => state.notifications)
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef(null)

  const items = notifications?.items ?? []
  const unreadCount = notifications?.unreadCount ?? 0
  const total = notifications?.total ?? 0
  const page = notifications?.page ?? 1
  const loading = notifications?.loading ?? false
  const loadingMore = notifications?.loadingMore ?? false
  const badgeLabel = formatBadge(unreadCount)

  const loadFirstPage = useCallback(
    () => dispatch(fetchNotifications({ page: 1, limit: PAGE_LIMIT, append: false })),
    [dispatch]
  )

  useEffect(() => {
    if (!isOpen) return undefined
    const handleMouseDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const handleToggle = () => {
    const nextOpen = !isOpen
    setIsOpen(nextOpen)
    if (nextOpen) loadFirstPage()
  }

  const handleSelectItem = (item) => {
    if (!item.isRead) dispatch(markAsRead(item.id))
    setIsOpen(false)
    if (typeof navigateTo === 'function') {
      const conversationId = item.category === 'CHAT' ? item.metadata?.conversationId : null
      if (conversationId) {
        navigateTo(resolveRoute(item), { viewOptions: { conversationId } })
      } else {
        navigateTo(resolveRoute(item))
      }
    }
  }

  const handleLoadMore = () => {
    dispatch(fetchNotifications({ page: page + 1, limit: PAGE_LIMIT, append: true }))
  }

  if (!NOTIFICATION_ROLES.includes(user?.role)) return null

  return (
    <div className="notif-bell-root" ref={containerRef}>
      <button
        type="button"
        className={`lumina-nav-pill-btn notif-bell-btn ${isOpen ? 'active' : ''}`}
        onClick={handleToggle}
        aria-label="Thông báo"
        aria-expanded={isOpen}
        title="Thông báo"
      >
        <MaterialCommunityIcon name="bell" className="pill-icon" size={18} />
        {badgeLabel && <span className="notif-bell-badge">{badgeLabel}</span>}
      </button>

      {isOpen && (
        <div className="notif-popover" role="dialog" aria-label="Danh sách thông báo">
          <div className="notif-popover-head">
            <span className="notif-head-icon">
              <MaterialCommunityIcon name="bell" size={16} />
            </span>
            <span className="notif-head-title">Thông báo</span>
            {unreadCount > 0 && (
              <button
                type="button"
                className="notif-head-link"
                onClick={() => dispatch(markAllAsRead())}
              >
                Đọc tất cả
              </button>
            )}
            <button
              type="button"
              className="notif-head-icon-btn"
              onClick={loadFirstPage}
              aria-label="Làm mới thông báo"
              title="Làm mới thông báo"
            >
              <MaterialCommunityIcon name="refresh" size={16} />
            </button>
          </div>

          <div className="notif-popover-body">
            {loading && items.length === 0 && <p className="notif-state">Đang tải thông báo...</p>}

            {!loading && items.length === 0 && (
              <div className="notif-empty">
                <MaterialCommunityIcon name="bell" size={26} />
                <span>Chưa có thông báo nào.</span>
              </div>
            )}

            {items.map((item) => {
              const visual = resolveVisual(item)
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`notif-item ${item.isRead ? 'is-read' : 'is-unread'}`}
                  onClick={() => handleSelectItem(item)}
                >
                  <span className={`notif-item-icon tone-${visual.tone}`}>
                    <MaterialCommunityIcon name={visual.icon} size={18} />
                  </span>
                  <span className="notif-item-main">
                    <span className="notif-item-row">
                      <span className="notif-item-heading">
                        {!item.isRead && <span className="notif-item-dot" aria-hidden="true" />}
                        <span className="notif-item-title">{item.title}</span>
                      </span>
                      <span className="notif-item-time">
                        <MaterialCommunityIcon name="clock-outline" size={12} />
                        <span>{formatRelativeTime(item.createdAt)}</span>
                      </span>
                    </span>
                    <span className="notif-item-body">{item.body}</span>
                    <span className="notif-item-tag">{CATEGORY_LABELS[item.category] || 'Chung'}</span>
                  </span>
                </button>
              )
            })}
          </div>

          <div className="notif-popover-foot">
            <span className="notif-foot-count">Lịch sử {total} thông báo</span>
            {items.length < total && (
              <button
                type="button"
                className="notif-foot-more"
                onClick={handleLoadMore}
                disabled={loadingMore}
              >
                Xem thêm
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
