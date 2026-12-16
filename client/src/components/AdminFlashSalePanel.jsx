import { useCallback, useEffect, useMemo, useState } from 'react'
import bookService from '../services/bookService'
import flashSaleService from '../services/flashSaleService'
import { formatCurrency } from '../utils/formatters'

function AdminFlashSalePanel({ onShowToast }) {
  const [books, setBooks] = useState([])
  const [sales, setSales] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ name: '', discountPercent: '10', startsAt: '', endsAt: '', bookIds: [] })
  const [bookSearch, setBookSearch] = useState('')
  const [statusPendingId, setStatusPendingId] = useState(null)
  const [currentTime, setCurrentTime] = useState(0)
  const filteredBooks = useMemo(() => {
    const query = bookSearch.trim().toLocaleLowerCase('vi')
    return query
      ? books.filter((book) => `${book.title} ${book.author || ''}`.toLocaleLowerCase('vi').includes(query))
      : books
  }, [books, bookSearch])

  const getStatus = (sale) => {
    if (sale.is_deleted) return { label: 'Đã ẩn', tone: 'hidden' }
    if (new Date(sale.starts_at).getTime() > currentTime) return { label: 'Sắp diễn ra', tone: 'upcoming' }
    if (new Date(sale.ends_at).getTime() <= currentTime) return { label: 'Đã kết thúc', tone: 'expired' }
    return { label: 'Đang diễn ra', tone: 'active' }
  }

  const formatDateTime = (value) => new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value))


  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [salesResponse, firstPage] = await Promise.all([
        flashSaleService.getAdminFlashSales(),
        bookService.getAdminBooks({ page: 1, limit: 100, isDelete: 0, sort: 'newest' }),
      ])
      const totalPages = Number(firstPage.totalPages ?? firstPage.data?.totalPages ?? 1)
      const pages = await Promise.all(Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
        bookService.getAdminBooks({ page: index + 2, limit: 100, isDelete: 0, sort: 'newest' })
      ))
      setBooks([...(firstPage.books || firstPage.data?.books || []), ...pages.flatMap((page) => page.books || page.data?.books || [])])
      setSales(salesResponse.flashSales || salesResponse.data?.flashSales || [])
    } catch (loadError) {
      onShowToast(loadError.response?.data?.message || loadError.message || 'Không thể tải Flash Sale.', 'error')
    } finally {
      setLoading(false)
    }
  }, [onShowToast])

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentTime(Date.now())
      load()
    }, 0)
    return () => clearTimeout(timer)
  }, [load])

  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(Date.now()), 30000)
    return () => clearInterval(interval)
  }, [])

  const toggleBook = (bookId) => {
    setForm((current) => ({
      ...current,
      bookIds: current.bookIds.includes(bookId)
        ? current.bookIds.filter((id) => id !== bookId)
        : [...current.bookIds, bookId],
    }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    setError('')
    const startsAt = new Date(form.startsAt)
    const endsAt = new Date(form.endsAt)
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
      setError('Thời điểm kết thúc phải sau thời điểm bắt đầu.')
      return
    }
    if (form.bookIds.length === 0) {
      setError('Chọn ít nhất một cuốn sách.')
      return
    }
    setSaving(true)
    try {
      await flashSaleService.createFlashSale({
        name: form.name.trim(),
        discountPercent: Number(form.discountPercent),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        bookIds: form.bookIds,
      })
      setForm({ name: '', discountPercent: '10', startsAt: '', endsAt: '', bookIds: [] })
      onShowToast('Đã tạo chiến dịch Flash Sale.')
      await load()
    } catch (saveError) {
      setError(saveError.response?.data?.message || saveError.message || 'Không thể tạo Flash Sale.')
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = async (sale) => {
    if (statusPendingId === sale.id) return
    setStatusPendingId(sale.id)
    try {
      await flashSaleService.changeFlashSaleStatus(sale.id, !sale.is_deleted)
      onShowToast(sale.is_deleted ? 'Đã khôi phục Flash Sale.' : 'Đã ẩn Flash Sale.')
      await load()
    } catch (statusError) {
      onShowToast(statusError.response?.data?.message || statusError.message || 'Không thể đổi trạng thái Flash Sale.', 'error')
    } finally {
      setStatusPendingId(null)
    }
  }

  return (
    <section className="admin-flash-sale-panel">
      <div className="admin-flash-sale-heading">
        <div>
          <h2>Flash Sale theo thời hạn</h2>
          <p>Chọn sách, mức giảm và thời gian áp dụng.</p>
        </div>
        <span className="admin-flash-sale-timezone">Giờ địa phương</span>
      </div>
      <form className="admin-flash-sale-form" onSubmit={submit}>
        <div className="admin-form-row">
          <div className="admin-form-group flex-2">
            <label htmlFor="flash-sale-name">Tên chiến dịch</label>
            <input id="flash-sale-name" value={form.name} maxLength={120} required onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </div>
          <div className="admin-form-group">
            <label htmlFor="flash-sale-discount">Giảm (%)</label>
            <input id="flash-sale-discount" type="number" min="1" max="100" required value={form.discountPercent} onChange={(event) => setForm({ ...form, discountPercent: event.target.value })} />
          </div>
        </div>
        <div className="admin-form-row">
          <div className="admin-form-group">
            <label htmlFor="flash-sale-start">Bắt đầu</label>
            <input id="flash-sale-start" type="datetime-local" required value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
          </div>
          <div className="admin-form-group">
            <label htmlFor="flash-sale-end">Kết thúc</label>
            <input id="flash-sale-end" type="datetime-local" required value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} />
          </div>
        </div>
        <fieldset className="admin-flash-sale-books">
          <div className="admin-flash-sale-books-header">
            <legend>Chọn sách áp dụng</legend>
            <span className="admin-flash-sale-selection-count">Đã chọn {form.bookIds.length}</span>
          </div>
          <input
            className="admin-flash-sale-search"
            type="search"
            value={bookSearch}
            onChange={(event) => setBookSearch(event.target.value)}
            placeholder="Tìm tên sách hoặc tác giả..."
            aria-label="Tìm sách áp dụng Flash Sale"
          />
          <div className="admin-flash-sale-book-list">
            {filteredBooks.map((book) => {
              const selected = form.bookIds.includes(book.id)
              return (
                <label key={book.id} className={`admin-flash-sale-book${selected ? ' selected' : ''}`}>
                  <input type="checkbox" checked={selected} onChange={() => toggleBook(book.id)} />
                  <span className="admin-flash-sale-book-copy">
                    <strong>{book.title}</strong>
                    <small>{book.author || 'Chưa có tác giả'}</small>
                  </span>
                  <span className="admin-flash-sale-book-price">{formatCurrency(book.price)}</span>
                </label>
              )
            })}
            {!loading && filteredBooks.length === 0 && (
              <div className="admin-flash-sale-empty-books">{books.length ? 'Không tìm thấy sách phù hợp.' : 'Chưa có sách đang kinh doanh.'}</div>
            )}
          </div>
        </fieldset>
        {error && <div className="admin-form-error" role="alert">{error}</div>}
        <button type="submit" className="admin-btn-primary" disabled={saving || loading}>
          {saving ? 'Đang tạo...' : 'Tạo Flash Sale'}
        </button>
      </form>
      <div className="admin-flash-sale-campaign-heading">
        <h3>Chiến dịch đã tạo</h3>
        <span>{sales.length} chiến dịch</span>
      </div>
      {loading ? <p className="admin-flash-sale-loading">Đang tải chiến dịch...</p> : sales.length === 0 ? (
        <div className="admin-flash-sale-empty">Chưa có chiến dịch Flash Sale.</div>
      ) : (
        <div className="admin-flash-sale-list">
          {sales.map((sale) => {
            const status = getStatus(sale)
            return (
              <article key={sale.id} className={`admin-flash-sale-campaign${sale.is_deleted ? ' is-hidden' : ''}`}>
                <div className="admin-flash-sale-campaign-main">
                  <div className="admin-flash-sale-campaign-title-row">
                    <h4>{sale.name}</h4>
                    <span className={`admin-flash-sale-status ${status.tone}`}>{status.label}</span>
                  </div>
                  <div className="admin-flash-sale-campaign-metrics">
                    <span className="admin-flash-sale-discount">−{sale.discount_percent}%</span>
                    <span>{sale.book_count} sách</span>
                  </div>
                  <p className="admin-flash-sale-campaign-books">{sale.book_titles || 'Không có sách'}</p>
                  <div className="admin-flash-sale-campaign-dates">
                    <span>Bắt đầu <strong>{formatDateTime(sale.starts_at)}</strong></span>
                    <span>Kết thúc <strong>{formatDateTime(sale.ends_at)}</strong></span>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-btn-secondary admin-flash-sale-toggle"
                  onClick={() => toggleStatus(sale)}
                  disabled={statusPendingId === sale.id}
                >
                  {statusPendingId === sale.id ? 'Đang cập nhật...' : sale.is_deleted ? 'Khôi phục' : 'Ẩn chiến dịch'}
                </button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default AdminFlashSalePanel
