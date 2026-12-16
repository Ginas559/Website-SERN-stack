import { useRef, useState } from 'react'
import IsbnScanner from './IsbnScanner'
import bookService from '../services/bookService'
import { formatCurrency } from '../utils/formatters'
import { useEscapeClose } from '../utils/listSyncHooks'

function getStatusLabel(status) {
  if (status === 'AVAILABLE') return 'Còn hàng'
  if (status === 'OUT_OF_STOCK') return 'Hết hàng'
  if (status === 'INACTIVE') return 'Sách đang ẩn'
  if (status === 'NOT_FOUND') return 'Không tìm thấy'
  return status
}

function getStatusClass(status) {
  if (status === 'AVAILABLE') return 'available'
  if (status === 'OUT_OF_STOCK') return 'out-of-stock'
  if (status === 'INACTIVE') return 'inactive'
  return 'neutral'
}

function normalizeLookupKey(value) {
  return String(value || '').replace(/[\s-]/g, '')
}

const ISBN_LOOKUP_HISTORY_KEY = 'sern:isbn-lookup-history'

function readLookupHistory() {
  try {
    const storedHistory = sessionStorage.getItem(ISBN_LOOKUP_HISTORY_KEY)
    if (!storedHistory) return { history: [], error: '' }
    const parsedHistory = JSON.parse(storedHistory)
    if (!Array.isArray(parsedHistory)) return { history: [], error: '' }
    return {
      history: parsedHistory.filter((item) => item && item.isbn).slice(0, 5),
      error: '',
    }
  } catch {
    return { history: [], error: 'Không thể khôi phục lịch sử quét trong phiên này.' }
  }
}

function IsbnLookupModal({ isOpen, onClose, onSelectBook, adminMode = false }) {
  const [result, setResult] = useState(null)
  const [initialHistory] = useState(readLookupHistory)
  const [error, setError] = useState(initialHistory.error)
  const [loading, setLoading] = useState(false)
  const [scannerKey, setScannerKey] = useState(0)
  const lookupCacheRef = useRef(new Map())
  const activeLookupRef = useRef('')
  const [history, setHistory] = useState(initialHistory.history)
  const [historyOpen, setHistoryOpen] = useState(false)

  useEscapeClose(isOpen, onClose)

  if (!isOpen) return null

  const addToHistory = (lookupResult, lookupKey) => {
    const resultKey = normalizeLookupKey(lookupResult.isbn || lookupKey)
    const nextHistory = [
      lookupResult,
      ...history.filter((item) => normalizeLookupKey(item.isbn) !== resultKey),
    ].slice(0, 5)
    setHistory(nextHistory)
    try {
      sessionStorage.setItem(ISBN_LOOKUP_HISTORY_KEY, JSON.stringify(nextHistory))
    } catch {
      setError('Không thể lưu lịch sử quét trong phiên này.')
    }
  }

  const handleScan = async (isbn) => {
    const lookupKey = normalizeLookupKey(isbn)
    if (!lookupKey || activeLookupRef.current) return

    const cachedResult = lookupCacheRef.current.get(lookupKey)
    if (cachedResult) {
      setError('')
      setResult(cachedResult)
      addToHistory(cachedResult, lookupKey)
      setHistoryOpen(false)
      return
    }

    activeLookupRef.current = lookupKey
    setLoading(true)
    setError('')
    try {
      const lookupResult = await bookService.getByIsbn(isbn)
      lookupCacheRef.current.set(lookupKey, lookupResult)
      addToHistory(lookupResult, lookupKey)
      setResult(lookupResult)
    } catch (requestError) {
      setError(requestError.message || 'Không thể tra cứu ISBN.')
    } finally {
      if (activeLookupRef.current === lookupKey) {
        activeLookupRef.current = ''
        setLoading(false)
      }
    }
  }

  const book = result?.book
  const canOpenBook = Boolean(result?.found && book?.id)
  const handleScanAgain = () => {
    setResult(null)
    setError('')
    setHistoryOpen(false)
    setScannerKey((currentKey) => currentKey + 1)
  }

  const handleCameraStart = () => {
    setResult(null)
    setError('')
    setHistoryOpen(false)
  }

  const handleHistorySelect = (historyResult) => {
    setResult(historyResult)
    setError('')
  }

  const handleHistoryToggle = () => {
    setHistoryOpen((isOpenState) => !isOpenState)
  }

  return (
    <div className="isbn-lookup-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="isbn-lookup-modal" role="dialog" aria-modal="true" aria-labelledby="isbn-lookup-title">
        <div className="isbn-lookup-header">
          <div>
            <span className="isbn-lookup-kicker">TRA CỨU NỘI BỘ</span>
            <h2 id="isbn-lookup-title">Quét ISBN</h2>
          </div>
          <button type="button" className="isbn-lookup-close" onClick={onClose} aria-label="Đóng tra cứu ISBN">×</button>
        </div>
        <p className="isbn-lookup-description">Quét hoặc nhập ISBN-13 để kiểm tra sách trong BookWeb.</p>
         <IsbnScanner
           key={scannerKey}
           onScan={handleScan}
           onCameraStart={handleCameraStart}
           historyCount={history.length}
           historyOpen={historyOpen}
           onHistoryToggle={handleHistoryToggle}
           disabled={loading}
           collapseCamera={Boolean(result) || historyOpen}
           autoStart
         />
         {history.length > 0 && historyOpen ? (
           <div className="isbn-lookup-history">
             <div className="isbn-lookup-history-list" role="list">
                {history.map((historyResult, index) => (
                  <button
                    key={normalizeLookupKey(historyResult.isbn)}
                    type="button"
                    className="isbn-lookup-history-item"
                    onClick={() => handleHistorySelect(historyResult)}
                  >
                    <span className="isbn-lookup-history-index">{index + 1}</span>
                    {historyResult.book?.image ? (
                      <img src={historyResult.book.image} alt="" />
                    ) : (
                      <span className="isbn-lookup-history-placeholder">ISBN</span>
                    )}
                    <span className="isbn-lookup-history-content">
                      <strong>{historyResult.book?.title || `ISBN ${historyResult.isbn}`}</strong>
                      <span>{getStatusLabel(historyResult.status)} · {historyResult.isbn}</span>
                    </span>
                  </button>
                ))}
             </div>
          </div>
        ) : null}
        {loading ? <p className="isbn-lookup-status">Đang kiểm tra ISBN...</p> : null}
        {error ? <p className="isbn-lookup-error" role="alert">{error}</p> : null}
        {result && !result.found ? (
          <div className="isbn-lookup-result isbn-lookup-result-empty" role="status">
            <strong>{getStatusLabel(result.status)}</strong>
            <span>{result.status === 'INACTIVE' ? 'Sách này hiện không được kinh doanh.' : `Không có sách với ISBN ${result.isbn} trong hệ thống.`}</span>
          </div>
        ) : null}
        {book ? (
          <div className={`isbn-lookup-result isbn-lookup-result-${getStatusClass(result.status)}`} role="status" aria-live="polite">
            <div className="isbn-lookup-result-heading">
              <span className="isbn-lookup-result-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false">
                  <path d="M12 2a10 10 0 1 0 10 10A10.01 10.01 0 0 0 12 2Zm-1.05 14.2-3.2-3.2 1.42-1.42 1.78 1.79 4.88-4.88 1.42 1.42-6.3 6.29Z" />
                </svg>
              </span>
              <span className="isbn-lookup-result-heading-text">
                <strong>Kết quả tra cứu</strong>
                <span>Đã tìm thấy thông tin ấn phẩm</span>
              </span>
              <span className="isbn-lookup-status-badge">{getStatusLabel(result.status)}</span>
            </div>
            <div className="isbn-lookup-book-main">
              {book.image ? <img src={book.image} alt={`Bìa sách ${book.title}`} /> : <div className="isbn-lookup-book-placeholder">BOOK</div>}
              <div>
                <h3>{book.title}</h3>
                <p>Tác giả: {book.author || 'Chưa cập nhật'}</p>
                <div className="isbn-lookup-isbn-highlight">
                  <span>ISBN-13</span>
                  <strong>{book.isbn}</strong>
                </div>
              </div>
            </div>
            <div className="isbn-lookup-book-details">
              <div className="isbn-lookup-detail-item isbn-lookup-detail-publisher">
                <span>Nhà xuất bản</span>
                <strong>{book.publisher || 'Chưa cập nhật'}</strong>
              </div>
              <div className="isbn-lookup-detail-item">
                <span>Giá bán</span>
                <strong className="isbn-lookup-price">{formatCurrency(book.price)}</strong>
              </div>
              <div className="isbn-lookup-detail-item">
                <span>Tổng tồn kho</span>
                <strong className={Number(book.quantity) > 0 ? 'isbn-lookup-stock-available' : 'isbn-lookup-stock-empty'}>
                  {Number(book.quantity) || 0} cuốn
                </strong>
              </div>
            </div>
            {canOpenBook ? (
              <button type="button" className="isbn-lookup-primary" onClick={() => { onSelectBook(book); onClose() }}>
                {adminMode ? 'Quản trị' : 'Chi tiết'}
              </button>
            ) : null}
          </div>
        ) : null}
         {result ? (
           <button type="button" className="isbn-lookup-secondary" onClick={handleScanAgain} disabled={loading}>
             Quét tiếp
           </button>
         ) : null}
      </section>
    </div>
  )
}

export default IsbnLookupModal
