import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import debounce from 'lodash.debounce'
import userService from '../services/userService'
import './ManagerStaffPage.css'

const PAGE_LIMIT = 10

const emptyResult = {
  users: [],
  total: 0,
  page: 1,
  limit: PAGE_LIMIT,
  totalPages: 0,
}

function isStaffListResponse(response) {
  return response
    && Array.isArray(response.users)
    && Number.isFinite(response.total)
    && Number.isFinite(response.page)
    && Number.isFinite(response.limit)
    && Number.isFinite(response.totalPages)
}

function ManagerStaffPage() {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [retryCount, setRetryCount] = useState(0)
  const [requestState, setRequestState] = useState(null)
  const requestIdRef = useRef(0)

  const commitSearch = useCallback((value) => {
    setSearch(value.trim())
    setPage(1)
  }, [])

  const debouncedSearch = useMemo(
    () => debounce(commitSearch, 400),
    [commitSearch]
  )

  useEffect(() => () => debouncedSearch.cancel(), [debouncedSearch])

  const requestKey = `${page}:${retryCount}:${search}`
  const currentRequest = requestState?.key === requestKey ? requestState : null
  const loading = !currentRequest
  const error = currentRequest?.error || ''
  const result = currentRequest?.result || { ...emptyResult, page }

  useEffect(() => {
    const requestId = ++requestIdRef.current

    userService.getManagerStaff({
      page,
      limit: PAGE_LIMIT,
      search: search.trim(),
    })
      .then((response) => {
        if (requestId !== requestIdRef.current) return
        if (!isStaffListResponse(response)) {
          setRequestState({
            key: requestKey,
            result: emptyResult,
            error: 'Dữ liệu danh sách nhân viên không đúng định dạng.',
          })
          return
        }
        const lastValidPage = Math.max(1, response.totalPages)
        if (page > lastValidPage || response.page > lastValidPage) {
          if (page !== lastValidPage) {
            setPage(lastValidPage)
            return
          }
          setRequestState({
            key: requestKey,
            result: emptyResult,
            error: 'Không thể tải trang hợp lệ cuối cùng của danh sách nhân viên.',
          })
          return
        }
        setRequestState({ key: requestKey, result: response, error: '' })
      })
      .catch((requestError) => {
        if (requestId === requestIdRef.current) {
          setRequestState({
            key: requestKey,
            result: { ...emptyResult, page },
            error: requestError.message || 'Không thể tải danh sách nhân viên.',
          })
        }
      })

    return () => {
      if (requestId === requestIdRef.current) requestIdRef.current += 1
    }
  }, [page, requestKey, search])

  const handleSearchChange = (event) => {
    const value = event.target.value
    setSearchInput(value)
    debouncedSearch(value)
  }

  const pageCount = Math.max(1, result.totalPages)
  const branchLabel = result.branch?.name
    ? `${result.branch.name}${result.branch.code ? ` (${result.branch.code})` : ''}`
    : 'chi nhánh của bạn'

  return (
    <section className="manager-staff-page" aria-labelledby="manager-staff-title">
      <header className="manager-staff-heading">
        <div>
          <p className="manager-staff-eyebrow">QUẢN LÝ NHÂN SỰ</p>
          <h1 id="manager-staff-title">Danh sách nhân viên</h1>
          <p>Danh sách Employee và Shipper thuộc phạm vi {branchLabel}.</p>
        </div>
        <div className="manager-staff-total" aria-live="polite">
          Tổng số: <strong>{result.total}</strong>
        </div>
      </header>

      <div className="manager-staff-toolbar">
        <label htmlFor="manager-staff-search">Tìm nhân viên</label>
        <input
          id="manager-staff-search"
          type="search"
          value={searchInput}
          onChange={handleSearchChange}
          placeholder="Tên, email, số điện thoại hoặc username"
          maxLength="255"
        />
      </div>

      {error && (
        <div className="manager-staff-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setRetryCount((count) => count + 1)}>
            Thử lại
          </button>
        </div>
      )}

      <div className="manager-staff-table-wrap" aria-busy={loading}>
        <table className="manager-staff-table">
          <thead>
            <tr>
              <th scope="col">Họ và tên</th>
              <th scope="col">Email</th>
              <th scope="col">Số điện thoại</th>
              <th scope="col">Vai trò</th>
              <th scope="col">Xác minh email</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan="5" className="manager-staff-state">Đang tải danh sách nhân viên...</td>
              </tr>
            )}
            {!loading && !error && result.users.length === 0 && (
              <tr>
                <td colSpan="5" className="manager-staff-state">
                  {search ? 'Không tìm thấy nhân viên phù hợp.' : 'Chi nhánh chưa có nhân viên.'}
                </td>
              </tr>
            )}
            {!loading && !error && result.users.map((staff) => (
              <tr key={staff.id}>
                <td>{staff.full_name}</td>
                <td>{staff.email}</td>
                <td>{staff.phone_number || '—'}</td>
                <td>{staff.role}</td>
                <td>
                  <span className={`manager-staff-verification ${staff.isVerified ? 'verified' : 'pending'}`}>
                    {staff.isVerified ? 'Đã xác minh' : 'Chờ xác minh'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!loading && !error && (
        <footer className="manager-staff-pagination">
          <span>
            Trang {result.page} / {pageCount}
          </span>
          <div>
            <button
              type="button"
              onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
              disabled={page <= 1}
            >
              Trang trước
            </button>
            <button
              type="button"
              onClick={() => setPage((currentPage) => Math.min(pageCount, currentPage + 1))}
              disabled={page >= pageCount}
            >
              Trang sau
            </button>
          </div>
        </footer>
      )}
    </section>
  )
}

export default ManagerStaffPage
