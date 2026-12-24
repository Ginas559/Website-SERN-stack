import { useEffect, useRef, useState } from 'react'
import IsbnBarcode from './IsbnBarcode'
import { validateImageFile } from '../utils/imageUpload'

function parsePublicationYear(value) {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return null
  const year = Number(trimmed)
  return Number.isInteger(year) && year >= 1000 && year <= 2100 ? year : null
}

function getPublicationDateYear(value) {
  if (!value) return null
  const match = /^(\d{4})-/.exec(String(value))
  return match ? Number(match[1]) : null
}

function isDateInPublicationYear(dateValue, year) {
  if (!dateValue) return true
  return year !== null && getPublicationDateYear(dateValue) === year
}

function getDaysInMonth(year, month) {
  if (!year || !month) return 31
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function splitIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return { day: '', month: '' }
  return {
    day: String(Number(match[3])),
    month: String(Number(match[2])),
  }
}

function buildIsoDate(year, month, day) {
  if (!year || !month || !day) return ''
  const numericYear = Number(year)
  const numericMonth = Number(month)
  const numericDay = Number(day)
  if (
    !Number.isInteger(numericYear)
    || !Number.isInteger(numericMonth)
    || !Number.isInteger(numericDay)
    || numericMonth < 1
    || numericMonth > 12
    || numericDay < 1
    || numericDay > getDaysInMonth(numericYear, numericMonth)
  ) {
    return ''
  }
  return `${String(numericYear).padStart(4, '0')}-${String(numericMonth).padStart(2, '0')}-${String(numericDay).padStart(2, '0')}`
}

function normalizeIsbn13(value) {
  const normalized = value.replace(/[\s-]/g, '')
  if (!/^\d{13}$/.test(normalized) || (!normalized.startsWith('978') && !normalized.startsWith('979'))) {
    throw new Error('ISBN phải là mã ISBN-13 hợp lệ bắt đầu bằng 978 hoặc 979.')
  }
  const checksum = normalized
    .slice(0, 12)
    .split('')
    .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0)
  if ((10 - (checksum % 10)) % 10 !== Number(normalized[12])) {
    throw new Error('ISBN-13 không hợp lệ do sai chữ số kiểm tra.')
  }
  return normalized
}

function BookModalContent({ mode, book, categories = [], onClose, onSave }) {
  const activeCategoryIds = new Set(categories.map((category) => category.id))
  const linkedHiddenCategories = mode === 'edit' && book
    ? (book.categories || []).filter((category) => (
      category.isDelete === true
      || category.isDelete === 1
      || !activeCategoryIds.has(category.id)
    ))
    : []
  const initialPublicationYear = mode === 'edit' && book && book.publication_year ? String(book.publication_year) : ''
  const rawInitialPublicationDate = mode === 'edit' && book && (book.publication_date || book.publicationDate)
    ? String(book.publication_date || book.publicationDate).slice(0, 10)
    : ''
  const initialPublicationDate = isDateInPublicationYear(
    rawInitialPublicationDate,
    parsePublicationYear(initialPublicationYear)
  )
    ? rawInitialPublicationDate
    : ''
  const initialPublicationDateParts = splitIsoDate(initialPublicationDate)
  const [publicationDateParts, setPublicationDateParts] = useState(initialPublicationDateParts)
  const [formData, setFormData] = useState({
    title: mode === 'edit' && book ? (book.title || '') : '',
    author: mode === 'edit' && book ? (book.author || '') : '',
    isbn: mode === 'edit' && book ? (book.isbn || '') : '',
    publisher: mode === 'edit' && book ? (book.publisher || '') : '',
    publication_year: initialPublicationYear,
    edition: mode === 'edit' && book ? (book.edition || '') : '',
    price: mode === 'edit' && book && book.price !== undefined ? String(book.price) : '',
    discount: mode === 'edit' && book && book.discount !== undefined ? String(book.discount) : '0',
    quantity: mode === 'edit' && book && (book.quantity !== undefined || book.stock !== undefined || book.stockQuantity !== undefined) ? String(book.quantity ?? book.stockQuantity ?? book.stock) : '0',
    publication_date: initialPublicationDate,
    image: mode === 'edit' && book ? (book.image || '') : '',
    description: mode === 'edit' && book ? (book.description || '') : '',
    categoryIds: mode === 'edit' && book
      ? (book.categories || [])
        .filter((category) => activeCategoryIds.has(category.id))
        .map((category) => category.id)
      : [],
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [imageFile, setImageFile] = useState(null)
  const [imageError, setImageError] = useState('')
  const [imagePreview, setImagePreview] = useState('')
  const imagePreviewUrl = useRef(null)
  const [categorySelectionChanged, setCategorySelectionChanged] = useState(false)
  const parsedPublicationYear = parsePublicationYear(formData.publication_year)
  const publicationDateDisabled = parsedPublicationYear === null
  const dayCount = getDaysInMonth(parsedPublicationYear, Number(publicationDateParts.month) || null)
  const dayOptions = Array.from({ length: dayCount }, (_, index) => index + 1)
  const monthOptions = Array.from({ length: 12 }, (_, index) => index + 1)

  useEffect(() => {
    return () => {
      if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current)
    }
  }, [])

  const clearImageSelection = () => {
    if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current)
    imagePreviewUrl.current = null
    setImageFile(null)
    setImagePreview('')
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    if (name === 'image') {
      clearImageSelection()
      setImageError('')
    }
    setError('')
    if (name === 'publication_year') {
      const nextYear = parsePublicationYear(value)
      const nextDate = isDateInPublicationYear(formData.publication_date, nextYear)
        ? formData.publication_date
        : ''
      if (!nextDate) {
        setPublicationDateParts({ day: '', month: '' })
      }
      setFormData((prev) => ({
        ...prev,
        publication_year: value,
        publication_date: nextDate,
      }))
      return
    }
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handlePublicationDatePartChange = (part, value) => {
    setError('')
    const nextParts = { ...publicationDateParts, [part]: value }
    const maxDay = getDaysInMonth(parsedPublicationYear, Number(nextParts.month) || null)
    if (nextParts.day && Number(nextParts.day) > maxDay) {
      nextParts.day = ''
    }
    setPublicationDateParts(nextParts)
    const nextDate = parsedPublicationYear !== null
      ? buildIsoDate(parsedPublicationYear, nextParts.month, nextParts.day)
      : ''
    setFormData((prev) => ({ ...prev, publication_date: nextDate }))
  }

  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0] || null
    e.target.value = ''
    if (!file) {
      clearImageSelection()
      setImageError('')
      setError('')
      return
    }

    const validationError = validateImageFile(file)
    clearImageSelection()
    setImageError(validationError)
    setError(validationError || '')
    if (!validationError) {
      imagePreviewUrl.current = URL.createObjectURL(file)
      setImageFile(file)
      setImagePreview(imagePreviewUrl.current)
      setError('')
    }
  }

  const handleCategoryToggle = (catId) => {
    setCategorySelectionChanged(true)
    setError('')
    setFormData((prev) => {
      const exists = prev.categoryIds.includes(catId)
      const nextCategoryIds = exists
        ? prev.categoryIds.filter((id) => id !== catId)
        : [...prev.categoryIds, catId]
      return { ...prev, categoryIds: nextCategoryIds }
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (imageError) {
      setError(imageError)
      return
    }
    if (!formData.title.trim()) {
      setError('Tiêu đề sách không được để trống.')
      return
    }
    if (!formData.author.trim()) {
      setError('Tên tác giả không được để trống.')
      return
    }
    if (!formData.isbn.trim()) {
      setError('ISBN-13 không được để trống.')
      return
    }
    if (!formData.publisher.trim()) {
      setError('Nhà xuất bản không được để trống.')
      return
    }
    let normalizedIsbn
    try {
      normalizedIsbn = normalizeIsbn13(formData.isbn)
    } catch (err) {
      setError(err.message)
      return
    }
    const publicationYear = parsePublicationYear(formData.publication_year)
    if (formData.publication_year.trim() && publicationYear === null) {
      setError('Năm xuất bản phải là số nguyên từ 1000 đến 2100.')
      return
    }
    const hasPublicationDay = Boolean(publicationDateParts.day)
    const hasPublicationMonth = Boolean(publicationDateParts.month)
    if (hasPublicationDay !== hasPublicationMonth) {
      setError('Vui lòng chọn đủ ngày và tháng xuất bản, hoặc để trống cả hai.')
      return
    }
    if (hasPublicationDay && hasPublicationMonth && parsedPublicationYear === null) {
      setError('Vui lòng nhập năm xuất bản trước khi chọn ngày xuất bản.')
      return
    }
    const publicationDate = hasPublicationDay && hasPublicationMonth
      ? buildIsoDate(parsedPublicationYear, publicationDateParts.month, publicationDateParts.day)
      : null
    if (hasPublicationDay && hasPublicationMonth && !publicationDate) {
      setError(`Ngày xuất bản không hợp lệ trong năm ${parsedPublicationYear}.`)
      return
    }
    if (publicationDate && getPublicationDateYear(publicationDate) !== publicationYear) {
      setError(`Ngày xuất bản phải nằm trong năm ${publicationYear}.`)
      return
    }
    if (!/^\d+$/.test(formData.price.trim())) {
      setError('Giá bán sách phải là số nguyên lớn hơn 0.')
      return
    }
    const priceNum = Number(formData.price)
    if (!Number.isSafeInteger(priceNum) || priceNum <= 0) {
      setError('Giá bán sách phải lớn hơn 0.')
      return
    }
    if (!/^\d+$/.test(formData.discount.trim())) {
      setError('Tỉ lệ giảm giá phải là số nguyên từ 0% đến 100%.')
      return
    }
    const discountNum = Number(formData.discount || 0)
    if (!Number.isSafeInteger(discountNum) || discountNum < 0 || discountNum > 100) {
      setError('Tỉ lệ giảm giá phải từ 0% đến 100%.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        title: formData.title.trim(),
        author: formData.author.trim(),
        isbn: normalizedIsbn,
        publisher: formData.publisher.trim(),
        publication_year: publicationYear,
        edition: formData.edition.trim() || null,
        price: priceNum,
        discount: discountNum,
        publication_date: publicationDate,
        image: formData.image.trim() || null,
        description: formData.description.trim() || null,
        ...(mode !== 'edit' || categorySelectionChanged ? { categoryIds: formData.categoryIds } : {}),
      }
      await onSave(payload, book?.id, imageFile)
      onClose()
    } catch (err) {
      const message =
        typeof err === 'string'
          ? err
          : err?.message
            || err?.response?.data?.message
      setError(typeof message === 'string' && message.trim() ? message : 'Không thể lưu ấn phẩm.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-modal-backdrop">
      <div className="admin-modal">
        <div className="admin-modal-header">
          <h3>{mode === 'edit' ? 'Chỉnh sửa ấn phẩm' : 'Thêm ấn phẩm mới'}</h3>
          <button type="button" className="admin-modal-close" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit} className="admin-modal-form" noValidate>
          {error && (
            <div className="admin-modal-error-banner" role="alert" aria-live="polite">
              {error}
            </div>
          )}
          <div className="admin-form-row">
            <div className="admin-form-group flex-2">
              <label>Tiêu đề sách *</label>
              <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                placeholder="VD: Nhà Giả Kim"
                required
              />
            </div>
            <div className="admin-form-group flex-1">
              <label>Tác giả *</label>
              <input
                type="text"
                name="author"
                value={formData.author}
                onChange={handleChange}
                placeholder="VD: Paulo Coelho"
                required
              />
            </div>
          </div>
          {formData.isbn.trim() ? (
            <IsbnBarcode
              isbn={formData.isbn}
              showActions
              exportErrorClassName="admin-modal-error-banner"
            />
          ) : null}
          <div className="admin-form-row">
            <div className="admin-form-group flex-1">
              <label>ISBN-13 *</label>
              <input type="text" name="isbn" value={formData.isbn} onChange={handleChange} placeholder="VD: 978-0-306-40615-7" maxLength="17" required />
            </div>
            <div className="admin-form-group flex-2">
              <label>Nhà xuất bản *</label>
              <input type="text" name="publisher" value={formData.publisher} onChange={handleChange} placeholder="VD: Nhà xuất bản Trẻ" maxLength="255" required />
            </div>
          </div>
          <div className="admin-form-row">
            <div className="admin-form-group flex-1">
              <label>Năm xuất bản</label>
              <input type="number" name="publication_year" value={formData.publication_year} onChange={handleChange} min="1000" max="2100" />
            </div>
            <div className="admin-form-group flex-2">
              <label>Ấn bản / Lần in</label>
              <input type="text" name="edition" value={formData.edition} onChange={handleChange} maxLength="100" />
            </div>
          </div>
          <div className="admin-form-row">
            <div className="admin-form-group">
              <label>Giá bán (VNĐ) *</label>
              <input
                type="number"
                name="price"
                value={formData.price}
                onChange={handleChange}
                placeholder="VD: 79000"
                min="1"
                required
              />
            </div>
            <div className="admin-form-group">
              <label>Giảm giá (%)</label>
              <input
                type="number"
                name="discount"
                value={formData.discount}
                onChange={handleChange}
                placeholder="0 - 100"
                min="0"
                max="100"
              />
            </div>
            {mode === 'edit' && (
              <div className="admin-form-group">
                <label>Tổng tồn kho (đang hoạt động)</label>
                <input
                  type="number"
                  name="quantity"
                  value={formData.quantity}
                  readOnly
                  title="Điều chỉnh tồn kho theo chi nhánh ở mục Chi nhánh → Kho hàng"
                />
              </div>
            )}
          </div>
          <div className="admin-form-row">
            <div className="admin-form-group flex-2">
              <label>Link ảnh bìa (URL)</label>
              <input
                type="text"
                name="image"
                value={formData.image}
                onChange={handleChange}
                placeholder="https://..."
              />
              <input
                type="file"
                name="imageFile"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImageFileChange}
              />
              {(imagePreview || formData.image) && (
                <img
                  src={imagePreview || formData.image}
                  alt="Xem trước ảnh bìa"
                  style={{ display: 'block', maxWidth: 120, maxHeight: 160, marginTop: 8, objectFit: 'contain' }}
                />
              )}
            </div>
            <div className="admin-form-group flex-1">
              <label htmlFor="admin-book-publication-day">Ngày xuất bản</label>
              <div className="admin-date-parts" role="group" aria-label="Ngày xuất bản">
                <select
                  id="admin-book-publication-day"
                  name="publication_day"
                  value={publicationDateParts.day}
                  onChange={(event) => handlePublicationDatePartChange('day', event.target.value)}
                  disabled={publicationDateDisabled}
                  aria-label="Ngày"
                >
                  <option value="">Ngày</option>
                  {dayOptions.map((day) => (
                    <option key={day} value={String(day)}>{day}</option>
                  ))}
                </select>
                <select
                  name="publication_month"
                  value={publicationDateParts.month}
                  onChange={(event) => handlePublicationDatePartChange('month', event.target.value)}
                  disabled={publicationDateDisabled}
                  aria-label="Tháng"
                >
                  <option value="">Tháng</option>
                  {monthOptions.map((month) => (
                    <option key={month} value={String(month)}>{month}</option>
                  ))}
                </select>
                <input
                  name="publication_year_display"
                  value={parsedPublicationYear !== null ? String(parsedPublicationYear) : ''}
                  placeholder="Năm"
                  readOnly
                  tabIndex={-1}
                  aria-label="Năm (tự động theo Năm xuất bản)"
                  title="Năm tự động lấy từ ô Năm xuất bản và không thể chỉnh sửa"
                />
              </div>
              <small className="admin-text-muted">
                {parsedPublicationYear !== null
                  ? `Năm ${parsedPublicationYear} được khóa theo ô Năm xuất bản.`
                  : 'Nhập năm xuất bản trước để chọn ngày xuất bản.'}
              </small>
            </div>
          </div>
          <div className="admin-form-group">
            <label>Phân loại thể loại</label>
            <div className="admin-category-selector">
              {linkedHiddenCategories.length > 0 && (
                <div className="admin-text-muted">
                  Đang liên kết với thể loại đã ẩn: {linkedHiddenCategories.map((category) => category.name).join(', ')}.
                  Các liên kết này được giữ nguyên nếu bạn không thay đổi phân loại.
                </div>
              )}
              {categories.length === 0 ? (
                <span className="admin-text-muted">Chưa có thể loại nào trong hệ thống.</span>
              ) : (
                categories.map((cat) => {
                  const isChecked = formData.categoryIds.includes(cat.id)
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`admin-tag-checkbox ${isChecked ? 'selected' : ''}`}
                      onClick={() => handleCategoryToggle(cat.id)}
                    >
                      {isChecked ? '✓ ' : '+ '}
                      {cat.name}
                    </button>
                  )
                })
              )}
            </div>
          </div>
          <div className="admin-form-group">
            <label>Tóm tắt / Giới thiệu</label>
            <textarea
              name="description"
              rows="3"
              value={formData.description}
              onChange={handleChange}
              placeholder="Giới thiệu nội dung, cốt truyện hoặc thông điệp của cuốn sách..."
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="admin-btn-secondary" onClick={onClose} disabled={submitting}>
              Hủy
            </button>
            <button type="submit" className="admin-btn-primary" disabled={submitting}>
              {submitting ? 'Đang lưu...' : mode === 'edit' ? 'Cập nhật' : 'Thêm ấn phẩm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AdminBookModal({ isOpen, mode, book, categories = [], onClose, onSave }) {
  if (!isOpen) return null

  return (
    <BookModalContent
      key={mode === 'edit' && book ? book.id : 'create'}
      mode={mode}
      book={book}
      categories={categories}
      onClose={onClose}
      onSave={onSave}
    />
  )
}

export default AdminBookModal
