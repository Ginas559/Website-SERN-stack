import { useState } from 'react'
import Avatar from './common/avatar/Avatar'
import { MaterialCommunityIcon } from './common/Icons'
import communityService from '../services/communityService'
import { formatRelativeTime } from '../utils/relativeTime'
import { formatCurrency } from '../utils/formatters'
import { topicLabel } from '../utils/communityTopics'

const MAX_COMMENT_LENGTH = 1000
const BADGE_ROLES = ['Admin', 'Manager', 'Employee']

export default function CommunityPostCard({
  post,
  currentUser,
  navigateTo,
  onRequireAuth,
  onEdit,
  onDelete,
  onLikeUpdated,
  onCommentCountChange,
  onSelectMember = null,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comments, setComments] = useState(null)
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentsError, setCommentsError] = useState('')
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState('')
  const [sending, setSending] = useState(false)
  const [liking, setLiking] = useState(false)
  const [actionError, setActionError] = useState('')

  const authorName = post.author?.fullName || post.author?.username || 'Thành viên'
  const postMemberId = post.author?.id || post.userId || null
  const canSelectMember = typeof onSelectMember === 'function'
  const isOwner = Boolean(currentUser)
    && String(post.userId || '').toLowerCase() === String(currentUser.id || '').toLowerCase()
  const isAdmin = currentUser?.role === 'Admin'
  const finalPrice = Math.round(
    Math.max(0, Number(post.book?.price) || 0)
    * (100 - Math.max(0, Math.min(100, Number(post.book?.discount) || 0))) / 100,
  )

  const loadComments = () => {
    setCommentsLoading(true)
    setCommentsError('')
    communityService.getComments(post.id, { page: 1, limit: 50 })
      .then((result) => setComments(result?.comments || []))
      .catch(() => setCommentsError('Không tải được bình luận, vui lòng thử lại.'))
      .finally(() => setCommentsLoading(false))
  }

  const handleToggleComments = () => {
    const next = !commentsOpen
    setCommentsOpen(next)
    if (next && comments === null && !commentsLoading) loadComments()
  }

  const handleLike = async () => {
    if (!currentUser) {
      onRequireAuth()
      return
    }
    if (liking) return
    setLiking(true)
    setActionError('')
    try {
      const result = await communityService.toggleLike(post.id)
      onLikeUpdated(post.id, result)
    } catch (error) {
      setActionError(error?.message || 'Không thể thả tim, vui lòng thử lại.')
    } finally {
      setLiking(false)
    }
  }

  const handleSendComment = async (event) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text) {
      setDraftError('Bình luận không được để trống.')
      return
    }
    if (text.length > MAX_COMMENT_LENGTH) {
      setDraftError(`Bình luận tối đa ${MAX_COMMENT_LENGTH} ký tự.`)
      return
    }
    setSending(true)
    setDraftError('')
    try {
      const saved = await communityService.createComment(post.id, { content: text })
      if (saved) {
        setComments((current) => [...(current || []), saved])
        onCommentCountChange(post.id, (post.commentCount || 0) + 1)
        setDraft('')
      }
    } catch (error) {
      setDraftError(error?.message || 'Không thể gửi bình luận.')
    } finally {
      setSending(false)
    }
  }

  const handleDeleteComment = async (commentId) => {
    try {
      await communityService.deleteComment(commentId)
      setComments((current) => (current || []).filter((comment) => comment.id !== commentId))
      onCommentCountChange(post.id, Math.max(0, (post.commentCount || 0) - 1))
    } catch (error) {
      setCommentsError(error?.message || 'Không thể xóa bình luận.')
    }
  }

  return (
    <article className="community-card">
      <header className="community-card-header">
        <div className="community-card-author">
          {canSelectMember && postMemberId ? (
            <button
              type="button"
              className="community-author-trigger"
              onClick={() => onSelectMember(postMemberId)}
            >
              <Avatar src={post.author?.avatar} name={authorName} size={40} />
              <span className="community-card-name">
                {authorName}
                {BADGE_ROLES.includes(post.author?.role) && (
                  <span className="community-role-badge">{post.author.role}</span>
                )}
              </span>
            </button>
          ) : (
            <span className="community-author-static">
              <Avatar src={post.author?.avatar} name={authorName} size={40} />
              <span className="community-card-name">
                {authorName}
                {BADGE_ROLES.includes(post.author?.role) && (
                  <span className="community-role-badge">{post.author.role}</span>
                )}
              </span>
            </span>
          )}
          <span className="community-card-meta">
            <MaterialCommunityIcon name="clock-outline" size={13} />
            {formatRelativeTime(post.createdAt)}
            <span className="community-meta-sep">·</span>
            <span className="community-card-topic">#{topicLabel(post.topic)}</span>
          </span>
        </div>
        {(isOwner || isAdmin) && (
          <div className="community-card-menu">
            <button
              type="button"
              className="community-menu-btn"
              aria-label="Tùy chọn bài viết"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <MaterialCommunityIcon name="dots-horizontal" size={18} />
            </button>
            {menuOpen && (
              <div className="community-menu-dropdown">
                {isOwner && (
                  <button type="button" onClick={() => { setMenuOpen(false); onEdit(post) }}>
                    <MaterialCommunityIcon name="pencil" size={14} /> Chỉnh sửa
                  </button>
                )}
                <button type="button" className="danger" onClick={() => { setMenuOpen(false); onDelete(post) }}>
                  <MaterialCommunityIcon name="delete" size={14} /> Xóa bài viết
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <div className="community-card-body">
        <p className="community-card-content">{post.content}</p>
        {post.imageUrl && (
          <a className="community-card-image-link" href={post.imageUrl} target="_blank" rel="noopener noreferrer">
            <img src={post.imageUrl} alt={`Ảnh minh họa bài viết ${post.id}`} className="community-card-image" />
          </a>
        )}
        {post.book && (
          <button
            type="button"
            className="community-book-tag"
            onClick={() => navigateTo({ tab: 'books', bookId: post.book.id })}
          >
            {post.book.image ? (
              <img src={post.book.image} alt="" className="community-book-tag-cover" />
            ) : (
              <span className="community-book-tag-cover community-book-tag-cover-empty">
                <MaterialCommunityIcon name="book-open-variant" size={16} />
              </span>
            )}
            <span className="community-book-tag-info">
              <strong>{post.book.title}</strong>
              <small>{post.book.author}</small>
            </span>
            <span className="community-book-tag-price">
              {Number(post.book.discount) > 0 && (
                <s>{formatCurrency(post.book.price)}</s>
              )}
              {formatCurrency(finalPrice)}
            </span>
          </button>
        )}
      </div>

      <div className="community-card-stats">
        <span className="community-stat-likes">
          <MaterialCommunityIcon name="heart" size={14} style={{ color: 'var(--accent-red)' }} />
          {post.likeCount || 0} tim
        </span>
        <button type="button" className="community-stat-comments" onClick={handleToggleComments}>
          <MaterialCommunityIcon name="message" size={14} />
          {post.commentCount || 0} bình luận
        </button>
      </div>

      <div className="community-card-actions">
        <button
          type="button"
          className={`community-action-btn ${post.isLiked ? 'active' : ''}`}
          onClick={handleLike}
          disabled={liking}
        >
          <MaterialCommunityIcon
            name={post.isLiked ? 'heart' : 'heart-outline'}
            size={17}
            style={post.isLiked ? { color: 'var(--accent-red)' } : undefined}
          />
          Thả tim
        </button>
        <button type="button" className="community-action-btn" onClick={handleToggleComments}>
          <MaterialCommunityIcon name="message" size={17} />
          Bình luận
        </button>
      </div>

      {actionError && <p className="community-field-error" role="alert">{actionError}</p>}

      {commentsOpen && (
        <div className="community-comments">
          {commentsLoading && <p className="community-comments-hint">Đang tải bình luận...</p>}
          {!commentsLoading && commentsError && (
            <p className="community-comments-hint">
              {commentsError}{' '}
              <button type="button" className="community-link-btn" onClick={loadComments}>Thử lại</button>
            </p>
          )}
          {!commentsLoading && (comments || []).map((comment) => {
            const commentName = comment.author?.fullName || comment.author?.username || 'Thành viên'
            const commentMemberId = comment.author?.id || comment.userId || null
            const canDelete = (currentUser && String(comment.userId || '').toLowerCase() === String(currentUser.id || '').toLowerCase())
              || isAdmin
            const commentAvatar = <Avatar src={comment.author?.avatar} name={commentName} size={28} />
            return (
              <div key={comment.id} className="community-comment">
                {canSelectMember && commentMemberId ? (
                  <button
                    type="button"
                    className="community-comment-avatar-trigger"
                    onClick={() => onSelectMember(commentMemberId)}
                  >
                    {commentAvatar}
                  </button>
                ) : (
                  commentAvatar
                )}
                <div className="community-comment-body">
                  <div className="community-comment-head">
                    {canSelectMember && commentMemberId ? (
                      <button
                        type="button"
                        className="community-comment-name-btn"
                        onClick={() => onSelectMember(commentMemberId)}
                      >
                        <strong>{commentName}</strong>
                      </button>
                    ) : (
                      <strong>{commentName}</strong>
                    )}
                    <span>{formatRelativeTime(comment.createdAt)}</span>
                    {canDelete && (
                      <button
                        type="button"
                        className="community-comment-delete"
                        aria-label="Xóa bình luận"
                        onClick={() => handleDeleteComment(comment.id)}
                      >
                        <MaterialCommunityIcon name="delete" size={13} />
                      </button>
                    )}
                  </div>
                  <p className="community-comment-text">{comment.content}</p>
                </div>
              </div>
            )
          })}
          {!commentsLoading && comments !== null && comments.length === 0 && !commentsError && (
            <p className="community-comments-hint">Chưa có bình luận nào. Hãy là người đầu tiên!</p>
          )}

          {currentUser ? (
            <form className="community-comment-form" onSubmit={handleSendComment}>
              <input
                type="text"
                placeholder="Viết bình luận của bạn..."
                maxLength={MAX_COMMENT_LENGTH}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button type="submit" className="community-btn-primary community-comment-send" disabled={sending || !draft.trim()}>
                Gửi
              </button>
            </form>
          ) : (
            <button type="button" className="community-login-hint" onClick={onRequireAuth}>
              <MaterialCommunityIcon name="lock" size={14} /> Đăng nhập để bình luận
            </button>
          )}
          {draftError && <p className="community-field-error" role="alert">{draftError}</p>}
        </div>
      )}
    </article>
  )
}
