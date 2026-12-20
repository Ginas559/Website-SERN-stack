import { useCallback, useEffect, useState } from 'react'
import communityService from '../services/communityService'
import CommunityPostCard from './CommunityPostCard'
import CommunityPostModal from './CommunityPostModal'
import Avatar from './common/avatar/Avatar'
import { MaterialCommunityIcon, FlameIcon } from './common/Icons'
import { COMMUNITY_TOPIC_OPTIONS, topicLabel } from '../utils/communityTopics'
import './CommunityPage.css'

const FEED_LIMIT = 10
const SEARCH_DEBOUNCE_MS = 400

const COMMUNITY_RULES = [
  { icon: 'shield-check', text: 'Tôn trọng mọi người đọc, không công kích cá nhân.' },
  { icon: 'check-circle-outline', text: 'Nội dung do bạn tự viết, không sao chép vi phạm bản quyền.' },
  { icon: 'check-circle-outline', text: 'Không spam, không đính kèm nội dung độc hại hoặc quảng cáo sai lệch.' },
]

export default function CommunityPage({ user = null, navigateTo }) {
  const [query, setQuery] = useState({ topic: 'ALL', search: '', sort: 'newest', scope: 'all' })
  const [feed, setFeed] = useState({ posts: [], total: 0, page: 1, status: 'loading', loadingMore: false, error: '' })
  const [highlights, setHighlights] = useState({ topics: [], topMembers: [], featuredPost: null, status: 'loading' })
  const [searchInput, setSearchInput] = useState('')
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState('')
  const [selectedMemberId, setSelectedMemberId] = useState(null)
  const [memberProfile, setMemberProfile] = useState({ data: null, loading: false, error: '' })
  const [profileReloadKey, setProfileReloadKey] = useState(0)

  const applyQuery = useCallback((patch, { force = false } = {}) => {
    const hasDiff = Object.entries(patch).some(([key, value]) => query[key] !== value)
    if (!force && !hasDiff) return
    setQuery((current) => ({ ...current, ...patch }))
    setFeed((current) => ({ ...current, status: 'loading', error: '' }))
  }, [query])

  useEffect(() => {
    let cancelled = false
    communityService.getPosts({ page: 1, limit: FEED_LIMIT, ...query, authorId: selectedMemberId || '' })
      .then((result) => {
        if (cancelled) return
        setFeed({
          posts: result?.posts || [],
          total: result?.total || 0,
          page: 1,
          status: 'ready',
          loadingMore: false,
          error: '',
        })
      })
      .catch((error) => {
        if (cancelled) return
        setFeed((current) => ({
          ...current,
          status: 'error',
          error: error?.message || 'Không tải được bảng tin, vui lòng thử lại.',
        }))
      })
    return () => { cancelled = true }
  }, [query, selectedMemberId])

  useEffect(() => {
    if (!selectedMemberId) return undefined
    let cancelled = false
    communityService.getMemberProfile(selectedMemberId)
      .then((result) => {
        if (cancelled) return
        setMemberProfile({ data: result || null, loading: false, error: '' })
      })
      .catch((error) => {
        if (cancelled) return
        setMemberProfile({ data: null, loading: false, error: error?.message || 'Không tải được hồ sơ thành viên.' })
      })
    return () => { cancelled = true }
  }, [selectedMemberId, profileReloadKey])

  useEffect(() => {
    let cancelled = false
    communityService.getHighlights()
      .then((result) => {
        if (cancelled) return
        setHighlights({
          topics: result?.topics || [],
          topMembers: result?.topMembers || [],
          featuredPost: result?.featuredPost || null,
          status: 'ready',
        })
      })
      .catch(() => {
        if (cancelled) return
        setHighlights((current) => ({ ...current, status: 'error' }))
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const term = searchInput.trim()
    if (term === query.search) return undefined
    const timer = setTimeout(() => applyQuery({ search: term }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchInput, query.search, applyQuery])

  const refreshHighlights = useCallback(() => {
    communityService.getHighlights()
      .then((result) => setHighlights({
        topics: result?.topics || [],
        topMembers: result?.topMembers || [],
        featuredPost: result?.featuredPost || null,
        status: 'ready',
      }))
      .catch(() => {})
  }, [])

  const requireLogin = useCallback(() => {
    setNotice('Bạn cần đăng nhập để tham gia Cộng đồng đọc sách.')
  }, [])

  const handleTopicSelect = (code) => {
    setNotice('')
    applyQuery({ topic: code })
  }

  const handleSelectMember = useCallback((memberId) => {
    if (!memberId) return
    const nextId = String(memberId).toLowerCase()
    if (selectedMemberId && String(selectedMemberId).toLowerCase() === nextId) {
      return
    }
    const preview = highlights.topMembers.find(
      (member) => String(member.id || '').toLowerCase() === nextId
    )
    setSelectedMemberId(memberId)
    setMemberProfile((current) => ({
      data: preview
        ? {
            id: preview.id,
            fullName: preview.fullName,
            username: preview.username,
            avatar: preview.avatar,
            postCount: preview.postCount || 0,
            totalLikes: preview.totalLikes || 0,
            totalComments: preview.totalComments || 0,
          }
        : current.data,
      loading: true,
      error: '',
    }))
    setProfileReloadKey((key) => key + 1)
    setNotice('')
    setSearchInput('')
    setQuery((current) => (
      current.scope === 'all' && current.search === ''
        ? current
        : { ...current, scope: 'all', search: '' }
    ))
    setFeed((current) => ({ ...current, status: 'loading', error: '' }))
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [selectedMemberId, highlights.topMembers])

  const handleBackToFeed = useCallback(() => {
    setSelectedMemberId(null)
    setMemberProfile({ data: null, loading: false, error: '' })
    setNotice('')
    setQuery((current) => (current.scope === 'all' ? current : { ...current, scope: 'all' }))
    setFeed((current) => ({ ...current, status: 'loading', error: '' }))
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [])

  const handleComposerOpen = (focus = null, presetTopic = null) => {
    if (!user) {
      requireLogin()
      return
    }
    setNotice('')
    setModal({
      key: Date.now(),
      mode: 'create',
      post: null,
      topic: presetTopic || 'BOOK_REVIEW',
      focus,
    })
  }

  const handleEditPost = (post) => {
    setModal({ key: Date.now(), mode: 'edit', post, topic: post.topic, focus: null })
  }

  const handleDeletePost = async (post) => {
    try {
      await communityService.deletePost(post.id)
      setFeed((current) => ({
        ...current,
        posts: current.posts.filter((item) => item.id !== post.id),
        total: Math.max(0, current.total - 1),
      }))
      refreshHighlights()
      setNotice('Đã xóa bài viết khỏi cộng đồng.')
    } catch (error) {
      setNotice(error?.message || 'Không thể xóa bài viết, vui lòng thử lại.')
    }
  }

  const handleLikeUpdated = (postId, { liked, likeCount }) => {
    setFeed((current) => ({
      ...current,
      posts: current.posts.map((item) => (
        item.id === postId ? { ...item, isLiked: liked, likeCount } : item
      )),
    }))
  }

  const handleCommentCountChange = (postId, count) => {
    setFeed((current) => ({
      ...current,
      posts: current.posts.map((item) => (
        item.id === postId ? { ...item, commentCount: count } : item
      )),
    }))
  }

  const handleSaved = (savedPost) => {
    const wasEditing = Boolean(modal?.post)
    setFeed((current) => {
      const exists = current.posts.some((item) => item.id === savedPost.id)
      return {
        ...current,
        posts: exists
          ? current.posts.map((item) => (item.id === savedPost.id ? savedPost : item))
          : [savedPost, ...current.posts],
        total: exists ? current.total : current.total + 1,
      }
    })
    refreshHighlights()
    setNotice(wasEditing ? 'Đã cập nhật bài viết.' : 'Đã đăng bài viết lên cộng đồng.')
  }

  const handleLoadMore = async () => {
    if (feed.loadingMore) return
    setFeed((current) => ({ ...current, loadingMore: true }))
    try {
      const result = await communityService.getPosts({ page: feed.page + 1, limit: FEED_LIMIT, ...query, authorId: selectedMemberId || '' })
      setFeed((current) => ({
        ...current,
        posts: [...current.posts, ...(result?.posts || [])],
        total: result?.total ?? current.total,
        page: current.page + 1,
        loadingMore: false,
      }))
    } catch (error) {
      setFeed((current) => ({
        ...current,
        loadingMore: false,
        error: error?.message || 'Không tải thêm được bài viết.',
      }))
    }
  }

  return (
    <div className="community-page">
      <aside className="community-col-left">
        <section className="community-side-card community-intro-card">
          <div className="community-intro-icon">
            <MaterialCommunityIcon name="account-group-outline" size={22} />
          </div>
          <h2>Cộng đồng BookStore</h2>
          <p>Nơi người yêu sách chia sẻ review, trích dẫn hay và gợi ý sách nên đọc.</p>
          {!user && (
            <button type="button" className="community-btn-primary community-intro-login" onClick={() => navigateTo({ tab: 'account' })}>
              Đăng nhập để tham gia
            </button>
          )}
        </section>

        <section className="community-side-card">
          <h3 className="community-side-title">
            <MaterialCommunityIcon name="tag" size={15} /> Chủ đề cộng đồng
          </h3>
          <div className="community-topic-list">
            <button
              type="button"
              className={`community-topic-item ${query.topic === 'ALL' ? 'active' : ''}`}
              onClick={() => handleTopicSelect('ALL')}
            >
              Tất cả
            </button>
            {COMMUNITY_TOPIC_OPTIONS.map((option) => (
              <button
                key={option.code}
                type="button"
                className={`community-topic-item ${query.topic === option.code ? 'active' : ''}`}
                onClick={() => handleTopicSelect(option.code)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>

        <section className="community-side-card">
          <h3 className="community-side-title">
            <MaterialCommunityIcon name="shield-check" size={15} /> Tiêu chuẩn cộng đồng
          </h3>
          <ul className="community-rules">
            {COMMUNITY_RULES.map((rule) => (
              <li key={rule.text}>
                <MaterialCommunityIcon name={rule.icon} size={14} />
                <span>{rule.text}</span>
              </li>
            ))}
          </ul>
        </section>
      </aside>

      <main className="community-col-center">
        {selectedMemberId && (
          <section className="community-member-banner">
            <div className="community-banner-top">
              <button type="button" className="community-back-btn" onClick={handleBackToFeed}>
                <MaterialCommunityIcon name="arrow-left" size={15} /> Quay lại bảng tin
              </button>
              {user && String(selectedMemberId).toLowerCase() === String(user.id || '').toLowerCase() && (
                <button type="button" className="community-btn-primary community-member-new-post" onClick={() => handleComposerOpen()}>
                  Đăng bài mới
                </button>
              )}
            </div>
            {memberProfile.loading && !memberProfile.data && (
              <div className="community-member-skeleton" role="status" aria-label="Đang tải hồ sơ thành viên">
                <span className="community-skeleton-avatar" aria-hidden="true" />
                <div className="community-skeleton-lines">
                  <span className="community-skeleton-line wide" aria-hidden="true" />
                  <span className="community-skeleton-line short" aria-hidden="true" />
                  <span className="community-skeleton-line medium" aria-hidden="true" />
                </div>
              </div>
            )}
            {!memberProfile.loading && memberProfile.error && (
              <p className="community-field-error">
                {memberProfile.error}{' '}
                <button type="button" className="community-link-btn" onClick={() => {
                  setMemberProfile({ data: null, loading: true, error: '' })
                  setProfileReloadKey((key) => key + 1)
                }}>
                  Thử lại
                </button>
              </p>
            )}
            {memberProfile.data && !memberProfile.error && (
              <div className="community-member-identity">
                <Avatar
                  src={memberProfile.data.avatar}
                  name={memberProfile.data.fullName || memberProfile.data.username}
                  size={64}
                />
                <div className="community-member-info">
                  <h2 className="community-member-name">
                    {memberProfile.data.fullName || memberProfile.data.username}
                    {memberProfile.data.role && (
                      <span className="community-role-badge">{memberProfile.data.role}</span>
                    )}
                  </h2>
                  <span className="community-member-username">@{memberProfile.data.username}</span>
                  <div className="community-member-stats">
                    <span>
                      <MaterialCommunityIcon name="book-open-variant" size={13} /> {memberProfile.data.postCount || 0} bài viết
                    </span>
                    <span>
                      <MaterialCommunityIcon name="heart" size={13} style={{ color: 'var(--accent-red)' }} /> {memberProfile.data.totalLikes || 0} tim
                    </span>
                    <span>
                      <MaterialCommunityIcon name="message" size={13} /> {memberProfile.data.totalComments || 0} bình luận
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        <div className="community-search-bar">
          <MaterialCommunityIcon name="magnify" size={16} />
          <input
            type="search"
            placeholder="Tìm kiếm bài viết, chủ đề hoặc tên sách..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            aria-label="Tìm kiếm bài viết"
          />
        </div>

        <div className="community-control-bar">
          <div className="community-seg">
            <button
              type="button"
              className={`community-seg-btn ${query.scope === 'all' ? 'active' : ''}`}
              onClick={() => applyQuery({ scope: 'all' })}
            >
              Bảng tin chung
            </button>
            <button
              type="button"
              className={`community-seg-btn ${query.scope === 'mine' ? 'active' : ''}`}
              onClick={() => {
                if (!user) {
                  requireLogin()
                  return
                }
                applyQuery({ scope: 'mine' })
              }}
            >
              {!user && <MaterialCommunityIcon name="lock" size={13} />} Bài viết của tôi
            </button>
          </div>
          <div className="community-seg">
            <button
              type="button"
              className={`community-seg-btn ${query.sort === 'newest' ? 'active' : ''}`}
              onClick={() => applyQuery({ sort: 'newest' })}
            >
              <MaterialCommunityIcon name="clock-outline" size={14} /> Mới nhất
            </button>
            <button
              type="button"
              className={`community-seg-btn ${query.sort === 'trending' ? 'active' : ''}`}
              onClick={() => applyQuery({ sort: 'trending' })}
            >
              <FlameIcon className="community-flame-icon" /> Thịnh hành
            </button>
          </div>
        </div>

        {notice && (
          <div className="community-notice" role="status">
            <span>{notice}</span>
            {!user && (
              <button type="button" className="community-link-btn" onClick={() => navigateTo({ tab: 'account' })}>
                Đăng nhập
              </button>
            )}
          </div>
        )}

        {!selectedMemberId && (
        <section className="community-composer">
          {user ? (
            <Avatar src={user.avatar} name={user.fullName || user.username} size={40} />
          ) : (
            <span className="community-composer-guest-avatar">
              <MaterialCommunityIcon name="account-group-outline" size={20} />
            </span>
          )}
          <button
            type="button"
            className="community-composer-trigger"
            onClick={() => handleComposerOpen()}
          >
            Chia sẻ cảm nhận đọc sách, trích dẫn hoặc hình ảnh...
          </button>
          <div className="community-composer-quick">
            <button type="button" onClick={() => handleComposerOpen('image')}>
              <MaterialCommunityIcon name="image-outline" size={14} /> Ảnh minh họa
            </button>
            <button type="button" onClick={() => handleComposerOpen(null, 'BOOK_REVIEW')}>
              <MaterialCommunityIcon name="star" size={14} /> Review sách
            </button>
            <button type="button" onClick={() => handleComposerOpen('book')}>
              <MaterialCommunityIcon name="book-open-variant" size={14} /> Gắn sách
            </button>
          </div>
        </section>
        )}

        {feed.status === 'loading' && feed.posts.length === 0 && (
          <div className="community-feed-status">
            <MaterialCommunityIcon name="refresh" size={16} /> Đang tải bảng tin...
          </div>
        )}
        {feed.status === 'error' && (
          <div className="community-feed-status error" role="alert">
            <span>{feed.error}</span>
            <button type="button" className="community-link-btn" onClick={() => applyQuery({}, { force: true })}>
              Thử lại
            </button>
          </div>
        )}
        {feed.status === 'ready' && feed.posts.length === 0 && (
          <div className="community-empty">
            <MaterialCommunityIcon name="message" size={26} />
            <p>
              {selectedMemberId
                ? 'Thành viên này chưa có bài viết nào.'
                : query.scope === 'mine'
                ? 'Bạn chưa đăng bài viết nào. Hãy chia sẻ cảm nhận đầu tiên!'
                : 'Chưa có bài viết nào cho bộ lọc này.'}
            </p>
          </div>
        )}
        {feed.posts.length > 0 && (
          <div className={`community-feed-list ${feed.status === 'loading' ? 'is-loading' : ''}`} aria-busy={feed.status === 'loading'}>
            {feed.posts.map((post) => (
              <CommunityPostCard
                key={post.id}
                post={post}
                currentUser={user}
                navigateTo={navigateTo}
                onRequireAuth={requireLogin}
                onEdit={handleEditPost}
                onDelete={handleDeletePost}
                onLikeUpdated={handleLikeUpdated}
                onCommentCountChange={handleCommentCountChange}
                onSelectMember={handleSelectMember}
              />
            ))}
          </div>
        )}
        {feed.status === 'ready' && feed.posts.length > 0 && feed.posts.length < feed.total && (
          <button
            type="button"
            className="community-load-more"
            onClick={handleLoadMore}
            disabled={feed.loadingMore}
          >
            {feed.loadingMore ? 'Đang tải...' : 'Xem thêm bài viết'}
          </button>
        )}
      </main>

      <aside className="community-col-right">
        <section className="community-side-card">
          <h3 className="community-side-title">
            <MaterialCommunityIcon name="lightning-bolt" size={15} /> Chủ đề sôi nổi
          </h3>
          {highlights.topics.length > 0 ? (
            <div className="community-hot-chips">
              {highlights.topics.map((topic) => (
                <button
                  key={topic.code}
                  type="button"
                  className={`community-hot-chip ${query.topic === topic.code ? 'active' : ''}`}
                  onClick={() => handleTopicSelect(topic.code)}
                >
                  {topic.label}
                  <span className="community-hot-count">{topic.count}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="community-side-hint">Chưa có dữ liệu chủ đề.</p>
          )}
        </section>

        <section className="community-side-card">
          <h3 className="community-side-title">
            <MaterialCommunityIcon name="trophy-outline" size={15} /> Thành viên tích cực
          </h3>
          {highlights.topMembers.length > 0 ? (
            <ol className="community-top-members">
              {highlights.topMembers.map((member, index) => (
                <li key={member.id} className="community-top-member">
                  <span className={`community-rank-badge rank-${index + 1}`}>{index + 1}</span>
                  <button
                    type="button"
                    className="community-top-member-btn"
                    onClick={() => handleSelectMember(member.id)}
                  >
                    <Avatar src={member.avatar} name={member.fullName || member.username} size={36} />
                    <div className="community-top-member-info">
                      <strong>{member.fullName || member.username}</strong>
                      <small>{member.postCount} bài · {member.totalLikes} tim</small>
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="community-side-hint">Chưa có thành viên nào đăng bài.</p>
          )}
        </section>

        <section className="community-side-card">
          <h3 className="community-side-title">
            <MaterialCommunityIcon name="star" size={15} /> Bài viết nổi bật tuần
          </h3>
          {highlights.featuredPost ? (
            <article className="community-featured">
              {highlights.featuredPost.imageUrl && (
                <img src={highlights.featuredPost.imageUrl} alt="" className="community-featured-image" />
              )}
              <p className="community-featured-excerpt">
                {highlights.featuredPost.content.length > 140
                  ? `${highlights.featuredPost.content.slice(0, 140)}...`
                  : highlights.featuredPost.content}
              </p>
              <div className="community-featured-meta">
                <span className="community-featured-topic">#{topicLabel(highlights.featuredPost.topic)}</span>
                <span>
                  <MaterialCommunityIcon name="heart" size={12} /> {highlights.featuredPost.likeCount || 0} tim
                  {' · '}
                  <MaterialCommunityIcon name="message" size={12} /> {highlights.featuredPost.commentCount || 0} bình luận
                </span>
              </div>
            </article>
          ) : (
            <p className="community-side-hint">Chưa có bài viết nổi bật.</p>
          )}
        </section>
      </aside>

      {modal && (
        <CommunityPostModal
          key={modal.key}
          open
          mode={modal.mode}
          initialPost={modal.post}
          initialTopic={modal.topic}
          initialFocus={modal.focus}
          onClose={() => setModal(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}
