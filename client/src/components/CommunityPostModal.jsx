import { useEffect, useRef, useState } from 'react'
import communityService from '../services/communityService'
import bookService from '../services/bookService'
import { validateImageFile } from '../utils/imageUpload'
import { formatCurrency } from '../utils/formatters'
import { MaterialCommunityIcon } from './common/Icons'
import { COMMUNITY_TOPIC_OPTIONS } from '../utils/communityTopics'

const MAX_POST_CONTENT = 3000
const BOOK_SEARCH_DEBOUNCE_MS = 350

export default function CommunityPostModal({
  open,
  mode = 'create',
  initialPost = null,
  initialTopic = 'BOOK_REVIEW',
  initialFocus = null,
  onClose,
  onSaved,
}) {
  const [topic, setTopic] = useState(() => initialPost?.topic || initialTopic)
  const [content, setContent] = useState(() => initialPost?.content || '')
  const [selectedBook, setSelectedBook] = useState(() => (mode === 'edit' ? initialPost?.book || null : null))
  const [bookSearch, setBookSearch] = useState('')
  const [bookResults, setBookResults] = useState([])
  const [bookSearching, setBookSearching] = useState(false)
  const [bookError, setBookError] = useState('')
  const [imageFile, setImageFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [existingImageUrl] = useState(() => (mode === 'edit' ? initialPost?.imageUrl || null : null))
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const fileInputRef = useRef(null)
  const contentInputRef = useRef(null)
  const bookSearchInputRef = useRef(null)
  const previewUrlRef = useRef(null)

  const trimmedLength = content.length
  const showExistingImage = Boolean(existingImageUrl) && !imageFile && !removeImage
  const visibleBookResults = bookSearch.trim() ? bookResults : []

  useEffect(() => {
    if (!open) return undefined
    if (initialFocus === 'image') fileInputRef.current?.click()
    else if (initialFocus === 'book') bookSearchInputRef.current?.focus()
    else contentInputRef.current?.focus()
    return undefined
  }, [open, initialFocus])

  useEffect(() => {
    if (!open) return undefined
    const term = bookSearch.trim()
    if (!term) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      setBookSearching(true)
      bookService.getPublicBooks({ search: term, limit: 6 })
        .then((response) => {
          if (cancelled) return
          setBookResults(response?.books || response?.data?.books || (Array.isArray(response) ? response : []))
          setBookError('')
          setBookSearching(false)
        })
        .catch(() => {
          if (cancelled) return
          setBookResults([])
          setBookError('Không tìm kiếm được sách, vui lòng thử lại.')
          setBookSearching(false)
        })
    }, BOOK_SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, bookSearch])

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [open, onClose])

  if (!open) return null

  const clearImagePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
  }

  const handlePickImage = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const invalidMessage = validateImageFile(file)
    if (invalidMessage) {
      setError(invalidMessage)
      event.target.value = ''
      return
    }
    clearImagePreview()
    const url = URL.createObjectURL(file)
    previewUrlRef.current = url
    setImageFile(file)
    setPreviewUrl(url)
    setRemoveImage(false)
    setError('')
  }

  const handleRemoveImage = () => {
    clearImagePreview()
    setImageFile(null)
    setPreviewUrl(null)
    setRemoveImage(true)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const text = content.trim()
    if (!text) {
      setError('Nội dung bài viết không được để trống.')
      return
    }
    if (text.length > MAX_POST_CONTENT) {
      setError(`Nội dung bài viết tối đa ${MAX_POST_CONTENT} ký tự.`)
      return
    }
    setSubmitting(true)
    setError('')
    try {
      let saved
      if (mode === 'edit' && initialPost) {
        saved = await communityService.updatePost(initialPost.id, {
          topic,
          content: text,
          bookId: selectedBook ? selectedBook.id : null,
          removeImage: removeImage && !imageFile,
          imageFile: imageFile || null,
        })
      } else {
        saved = await communityService.createPost({
          topic,
          content: text,
          bookId: selectedBook ? selectedBook.id : null,
          imageFile: imageFile || null,
        })
      }
      if (saved) onSaved(saved)
      onClose()
    } catch (submitError) {
      setError(submitError?.message || 'Không thể lưu bài viết, vui lòng thử lại.')
      setSubmitting(false)
    }
  }

  return (
    <div className="community-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="community-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="community-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="community-modal-header">
          <h2 id="community-modal-title" className="community-modal-title">
            {mode === 'edit' ? 'Chỉnh sửa bài viết' : 'Đăng bài lên cộng đồng'}
          </h2>
          <button type="button" className="community-modal-close" onClick={onClose} aria-label="Đóng">
            <MaterialCommunityIcon name="close" size={18} />
          </button>
        </div>

        <form className="community-modal-form" onSubmit={handleSubmit}>
          <div className="community-modal-field">
            <span className="community-modal-label">Chọn chủ đề</span>
            <div className="community-topic-chips">
              {COMMUNITY_TOPIC_OPTIONS.map((option) => (
                <button
                  key={option.code}
                  type="button"
                  className={`community-topic-chip ${topic === option.code ? 'active' : ''}`}
                  onClick={() => setTopic(option.code)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="community-modal-field">
            <label className="community-modal-label" htmlFor="community-post-content">Nội dung bài viết</label>
            <textarea
              id="community-post-content"
              ref={contentInputRef}
              className="community-textarea"
              rows={6}
              maxLength={MAX_POST_CONTENT}
              placeholder="Chia sẻ cảm nhận, trích dẫn hay câu hỏi của bạn..."
              value={content}
              onChange={(event) => setContent(event.target.value)}
            />
            <div className="community-counter">
              {trimmedLength}/{MAX_POST_CONTENT}
            </div>
          </div>

          <div className="community-modal-field">
            <span className="community-modal-label">Đính kèm 1 ảnh (tùy chọn)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="community-file-hidden"
              onChange={handlePickImage}
            />
            {showExistingImage ? (
              <div className="community-image-existing">
                <img src={existingImageUrl} alt="Ảnh hiện tại của bài viết" className="community-image-preview" />
                <button type="button" className="community-chip-btn" onClick={handleRemoveImage}>
                  <MaterialCommunityIcon name="delete" size={14} /> Gỡ ảnh
                </button>
              </div>
            ) : previewUrl ? (
              <div className="community-image-existing">
                <img src={previewUrl} alt="Xem trước ảnh tải lên" className="community-image-preview" />
                <button type="button" className="community-chip-btn" onClick={handleRemoveImage}>
                  <MaterialCommunityIcon name="delete" size={14} /> Bỏ ảnh đã chọn
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="community-chip-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <MaterialCommunityIcon name="image-outline" size={14} />
                {mode === 'edit' && existingImageUrl ? 'Đổi ảnh khác' : 'Chọn ảnh'}
              </button>
            )}
          </div>

          <div className="community-modal-field">
            <span className="community-modal-label">Gắn thẻ 1 cuốn sách trên cửa hàng (tùy chọn)</span>
            {selectedBook ? (
              <div className="community-book-tag community-book-tag-picked">
                {selectedBook.image ? (
                  <img src={selectedBook.image} alt="" className="community-book-tag-cover" />
                ) : (
                  <span className="community-book-tag-cover community-book-tag-cover-empty">
                    <MaterialCommunityIcon name="book-open-variant" size={16} />
                  </span>
                )}
                <span className="community-book-tag-info">
                  <strong>{selectedBook.title}</strong>
                  <small>{selectedBook.author} · {formatCurrency(selectedBook.price)}</small>
                </span>
                <button
                  type="button"
                  className="community-book-tag-remove"
                  aria-label="Gỡ sách đã chọn"
                  onClick={() => { setSelectedBook(null); setBookSearch('') }}
                >
                  ×
                </button>
              </div>
            ) : (
              <div className="community-book-picker">
                <div className="community-book-search">
                  <MaterialCommunityIcon name="magnify" size={15} />
                  <input
                    ref={bookSearchInputRef}
                    type="search"
                    placeholder="Tìm tên sách hoặc tác giả..."
                    value={bookSearch}
                    onChange={(event) => { setBookSearch(event.target.value); setBookError('') }}
                  />
                </div>
                {bookError && <p className="community-field-error">{bookError}</p>}
                {visibleBookResults.length > 0 && (
                  <ul className="community-book-results">
                    {visibleBookResults.map((book) => (
                      <li key={book.id}>
                        <button
                          type="button"
                          className="community-book-result"
                          onClick={() => { setSelectedBook(book); setBookSearch('') }}
                        >
                          {book.image ? (
                            <img src={book.image} alt="" className="community-book-tag-cover" />
                          ) : (
                            <span className="community-book-tag-cover community-book-tag-cover-empty">
                              <MaterialCommunityIcon name="book-open-variant" size={16} />
                            </span>
                          )}
                          <span className="community-book-tag-info">
                            <strong>{book.title}</strong>
                            <small>{book.author} · {formatCurrency(book.price)}</small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {bookSearch.trim() && bookSearching && (
                  <p className="community-book-searching">Đang tìm sách...</p>
                )}
              </div>
            )}
          </div>

          {error && <p className="community-field-error" role="alert">{error}</p>}

          <div className="community-modal-actions">
            <button type="button" className="community-btn-secondary" onClick={onClose} disabled={submitting}>
              Hủy bỏ
            </button>
            <button
              type="submit"
              className="community-btn-primary"
              disabled={submitting || !content.trim() || trimmedLength > MAX_POST_CONTENT}
            >
              {submitting ? 'Đang lưu...' : mode === 'edit' ? 'Lưu thay đổi' : 'Đăng bài'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
