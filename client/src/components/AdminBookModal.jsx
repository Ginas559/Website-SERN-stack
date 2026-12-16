import { useEffect, useRef, useState } from 'react'
import IsbnBarcode from './IsbnBarcode'
import { validateImageFile } from '../utils/imageUpload'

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
  const [formData, setFormData] = useState({
    title: mode === 'edit' && book ? (book.title || '') : '',
    author: mode === 'edit' && book ? (book.author || '') : '',
    isbn: mode === 'edit' && book ? (book.isbn || '') : '',
    publisher: mode === 'edit' && book ? (book.publisher || '') : '',
    publication_year: mode === 'edit' && book && book.publication_year ? String(book.publication_year) : '',
    edition: mode === 'edit' && book ? (book.edition || '') : '',
    price: mode === 'edit' && book && book.price !== undefined ? String(book.price) : '',
    purchase_price: mode === 'edit' && book && (book.purchase_price !== undefined || book.purchasePrice !== undefined) ? String(book.purchase_price ?? book.purchasePrice) : '',
    discount: mode === 'edit' && book && book.discount !== undefined ? String(book.discount) : '0',
    quantity: mode === 'edit' && book && (book.quantity !== undefined || book.stock !== undefined || book.stockQuantity !== undefined) ? String(book.quantity ?? book.stockQuantity ?? book.stock) : '0',
    publication_date: mode === 'edit' && book && (book.publication_date || book.publicationDate) ? String(book.publication_date || book.publicationDate).slice(0, 10) : '',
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
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0] || null
    e.target.value = ''
    if (!file) {
      clearImageSelection()
      setImageError('')
      return
    }

    const validationError = validateImageFile(file)
    clearImageSelection()
    setImageError(validationError)
    setError(validationError)
    if (!validationError) {
      imagePreviewUrl.current = URL.createObjectURL(file)
      setImageFile(file)
      setImagePreview(imagePreviewUrl.current)
    }
  }

  const handleCategoryToggle = (catId) => {
    setCategorySelectionChanged(true)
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
    const publicationYear = formData.publication_year.trim() ? Number(formData.publication_year) : null
    if (publicationYear !== null && (!Number.isInteger(publicationYear) || publicationYear < 1000 || publicationYear > 2100)) {
      setError('Năm xuất bản phải là số nguyên từ 1000 đến 2100.')
      return
    }
    const priceNum = Number(formData.price)
    if (!priceNum || priceNum <= 0) {
      setError('Giá bán sách phải lớn hơn 0.')
      return
    }
    const discountNum = Number(formData.discount || 0)
    if (discountNum < 0 || discountNum > 100) {
      setError('Tỉ lệ giảm giá phải từ 0% đến 100%.')
      return
    }
    const quantityNum = Number(formData.quantity || 0)
    if (quantityNum < 0) {
      setError('Số lượng tồn kho không được nhỏ hơn 0.')
      return
    }
    const purchaseNum = Number(formData.purchase_price || 0)
    if (purchaseNum < 0) {
      setError('Giá nhập kho không được nhỏ hơn 0.')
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
        purchase_price: purchaseNum,
        discount: discountNum,
        ...(mode !== 'edit' ? { quantity: quantityNum } : {}),
        publication_date: formData.publication_date || null,
        image: formData.image.trim() || null,
        description: formData.description.trim() || null,
        ...(mode !== 'edit' || categorySelectionChanged ? { categoryIds: formData.categoryIds } : {}),
      }
      await onSave(payload, book?.id, imageFile)
      onClose()
    } catch (err) {
      setError(err.message || 'Không thể lưu ấn phẩm.')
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
        <form onSubmit={handleSubmit} className="admin-modal-form">
          {error && <div className="admin-form-error">{error}</div>}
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
          {formData.isbn.trim() ? <IsbnBarcode isbn={formData.isbn} showActions /> : null}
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
              <label>Giá nhập (VNĐ)</label>
              <input
                type="number"
                name="purchase_price"
                value={formData.purchase_price}
                onChange={handleChange}
                placeholder="VD: 50000"
                min="0"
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
            <div className="admin-form-group">
              {mode === 'edit' ? (
                <>
                  <label>Tổng tồn kho (đang hoạt động)</label>
                  <input
                    type="number"
                    name="quantity"
                    value={formData.quantity}
                    readOnly
                    title="Điều chỉnh tồn kho theo chi nhánh ở mục Chi nhánh → Kho hàng"
                  />
                </>
              ) : (
                <>
                  <label>Tồn kho tại chi nhánh mặc định</label>
                  <input
                    type="number"
                    name="quantity"
                    value={formData.quantity}
                    onChange={handleChange}
                    placeholder="VD: 100"
                    min="0"
                  />
                </>
              )}
            </div>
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
              <label>Ngày xuất bản</label>
              <input
                type="date"
                name="publication_date"
                value={formData.publication_date}
                onChange={handleChange}
              />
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
