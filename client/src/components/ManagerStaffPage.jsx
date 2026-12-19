import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import debounce from 'lodash.debounce'
import userService from '../services/userService'
import chatService from '../services/chatService'
import Avatar from './common/avatar/Avatar.jsx'
import StaffWorkspaceHeader from './common/StaffWorkspaceHeader.jsx'
import StaffDetailModal from './common/StaffDetailModal.jsx'
import { MaterialCommunityIcon } from './common/Icons.jsx'
import './ManagerStaffPage.css'

const PAGE_LIMIT = 10

const ROLE_FILTERS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'Employee', label: 'Employee' },
  { value: 'Shipper', label: 'Shipper' },
]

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

function canMessageStaff(staff, canOpenChat) {
  return staff.role === 'Employee' && Boolean(staff.isVerified) && canOpenChat
}

function ManagerStaffPage({ navigateTo = null, embedded = false, onOpenChat = null, onStatsChange = null }) {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [retryCount, setRetryCount] = useState(0)
  const [requestState, setRequestState] = useState(null)
  const [roleFilter, setRoleFilter] = useState('all')
  const [detailStaff, setDetailStaff] = useState(null)
  const [openingChatUserId, setOpeningChatUserId] = useState('')
  const [chatError, setChatError] = useState('')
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

  const canOpenChat = typeof onOpenChat === 'function' || typeof navigateTo === 'function'
  const openChatTab = () => {
    if (typeof onOpenChat === 'function') onOpenChat()
    else if (typeof navigateTo === 'function') navigateTo({ tab: 'chat' })
  }

  const handleOpenChat = async (staff) => {
    if (openingChatUserId) return
    setOpeningChatUserId(staff.id)
    setChatError('')
    try {
      await chatService.openDirectConversation(staff.id)
      openChatTab()
    } catch (chatRequestError) {
      setChatError(chatRequestError?.response?.data?.message || chatRequestError.message || 'Không thể mở cuộc trò chuyện với nhân viên.')
    } finally {
      setOpeningChatUserId('')
    }
  }

  const pageCount = Math.max(1, result.totalPages)
  const branchLabel = result.branch?.name
    ? `${result.branch.name}${result.branch.code ? ` (${result.branch.code})` : ''}`
    : 'chi nhánh của bạn'

  const pageStats = useMemo(() => {
    const employees = result.users.filter((staff) => staff.role === 'Employee').length
    const shippers = result.users.filter((staff) => staff.role === 'Shipper').length
    const verified = result.users.filter((staff) => staff.isVerified).length
    return [
      { label: 'Tổng số', value: result.total, tone: 'neutral' },
      { label: 'Employee', value: employees, tone: 'info' },
      { label: 'Shipper', value: shippers, tone: 'info' },
      { label: 'Đã xác minh email', value: verified, tone: 'success' },
    ]
  }, [result.users, result.total])

  useEffect(() => {
    if (typeof onStatsChange !== 'function') return
    onStatsChange(pageStats.map((stat) => ({ label: stat.label, value: stat.value, success: stat.tone === 'success' })))
  }, [pageStats, onStatsChange])

  const visibleUsers = useMemo(() => {
    if (roleFilter === 'all') return result.users
    return result.users.filter((staff) => staff.role === roleFilter)
  }, [result.users, roleFilter])

  return (
    <section
      className="manager-staff-page"
      aria-label={embedded ? 'Danh sách nhân viên' : undefined}
      aria-labelledby={embedded ? undefined : 'manager-staff-title'}
    >
      {!embedded && (
        <StaffWorkspaceHeader
          eyebrow="QUẢN LÝ NHÂN SỰ"
          title="Danh sách nhân viên"
          titleId="manager-staff-title"
          description={`Danh sách Employee và Shipper thuộc phạm vi ${branchLabel}.`}
          stats={pageStats}
        />
      )}

      {error && (
        <div className="manager-staff-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setRetryCount((count) => count + 1)}>
            Thử lại
          </button>
        </div>
      )}

      {chatError && (
        <div className="manager-staff-chat-error" role="status">
          <span>{chatError}</span>
          <button type="button" onClick={() => setChatError('')}>Ẩn thông báo</button>
        </div>
      )}

      <div className="admin-table-container">
        <div className="admin-toolbar">
          <div className="admin-toolbar-filters">
            <input
              id="manager-staff-search"
              type="search"
              className="admin-search-input"
              value={searchInput}
              onChange={handleSearchChange}
              placeholder="Tìm theo tên, email, số điện thoại hoặc username"
              maxLength="255"
              aria-label="Tìm nhân viên"
            />
            <div className="manager-staff-pills" role="group" aria-label="Lọc theo vai trò">
              {ROLE_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={`manager-staff-pill ${roleFilter === filter.value ? 'active' : ''}`}
                  onClick={() => setRoleFilter(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>
          <div className="admin-toolbar-filters">
            <button type="button" className="admin-btn-secondary" onClick={() => setRetryCount((count) => count + 1)}>
              <MaterialCommunityIcon name="refresh" size={15} />
              Làm mới
            </button>
            {canOpenChat && (
              <button type="button" className="admin-btn-secondary" onClick={openChatTab}>
                <MaterialCommunityIcon name="message" size={15} />
                Chat với Admin
              </button>
            )}
          </div>
        </div>

        <div className="admin-table-wrapper" aria-busy={loading}>
          <table className="admin-table manager-staff-table">
            <thead>
              <tr>
                <th scope="col">Họ và tên</th>
                <th scope="col">Email</th>
                <th scope="col">Số điện thoại</th>
                <th scope="col">Vai trò</th>
                <th scope="col">Xác minh email</th>
                <th scope="col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="6" className="manager-staff-state">Đang tải danh sách nhân viên...</td>
                </tr>
              )}
              {!loading && !error && result.users.length === 0 && (
                <tr>
                  <td colSpan="6" className="manager-staff-state">
                    {search ? 'Không tìm thấy nhân viên phù hợp.' : 'Chi nhánh chưa có nhân viên.'}
                  </td>
                </tr>
              )}
              {!loading && !error && result.users.length > 0 && visibleUsers.length === 0 && (
                <tr>
                  <td colSpan="6" className="manager-staff-state">
                    Không có nhân viên với vai trò đã chọn trên trang này.
                  </td>
                </tr>
              )}
              {!loading && !error && visibleUsers.map((staff) => (
                <tr key={staff.id}>
                  <td>
                    <div className="manager-staff-name">
                      <Avatar src={staff.avatar} name={staff.full_name} size={32} />
                      <span>{staff.full_name}</span>
                    </div>
                  </td>
                  <td>{staff.email}</td>
                  <td>{staff.phone_number || '—'}</td>
                  <td>{staff.role}</td>
                  <td>
                    <span className={`manager-staff-verification ${staff.isVerified ? 'verified' : 'pending'}`}>
                      {staff.isVerified ? 'Đã xác minh' : 'Chờ xác minh'}
                    </span>
                  </td>
                  <td>
                    <div className="admin-table-actions">
                      <button type="button" className="admin-btn-action detail" onClick={() => setDetailStaff(staff)}>
                        <MaterialCommunityIcon name="eye-outline" size={15} />
                        Xem chi tiết
                      </button>
                      {canMessageStaff(staff, canOpenChat) && (
                        <button
                          type="button"
                          className="admin-btn-action edit"
                          disabled={openingChatUserId !== ''}
                          onClick={() => handleOpenChat(staff)}
                        >
                          <MaterialCommunityIcon name="message" size={15} />
                          {openingChatUserId === staff.id ? 'Đang mở...' : 'Nhắn tin'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && !error && (
          <div className="admin-pagination">
            <div className="admin-pagination-info">Hiển thị <strong>{visibleUsers.length}</strong> / <strong>{result.total}</strong> nhân viên</div>
            <div className="admin-pagination-controls">
              <button
                type="button"
                className="admin-btn-secondary"
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                disabled={page <= 1}
              >
                Trang trước
              </button>
              <span className="admin-page-current">Trang {result.page} / {pageCount}</span>
              <button
                type="button"
                className="admin-btn-secondary"
                onClick={() => setPage((currentPage) => Math.min(pageCount, currentPage + 1))}
                disabled={page >= pageCount}
              >
                Trang sau
              </button>
            </div>
          </div>
        )}
      </div>

      <StaffDetailModal
        open={Boolean(detailStaff)}
        title="Chi tiết nhân viên"
        onClose={() => setDetailStaff(null)}
      >
        {detailStaff && (
          <div className="manager-staff-detail">
            <div className="manager-staff-detail__identity">
              <Avatar src={detailStaff.avatar} name={detailStaff.full_name} size={64} alt={detailStaff.full_name} />
              <div>
                <p className="manager-staff-detail__name">{detailStaff.full_name}</p>
                <span className={`manager-staff-verification ${detailStaff.isVerified ? 'verified' : 'pending'}`}>
                  {detailStaff.isVerified ? 'Đã xác minh' : 'Chờ xác minh'}
                </span>
              </div>
            </div>
            <dl className="manager-staff-detail__fields">
              <div><dt>Username</dt><dd>{detailStaff.username || '—'}</dd></div>
              <div><dt>Email</dt><dd>{detailStaff.email || '—'}</dd></div>
              <div><dt>Số điện thoại</dt><dd>{detailStaff.phone_number || '—'}</dd></div>
              <div><dt>Vai trò</dt><dd>{detailStaff.role}</dd></div>
              <div>
                <dt>Trạng thái xác minh email</dt>
                <dd>{detailStaff.isVerified ? 'Email đã được xác minh' : 'Email chưa được xác minh'}</dd>
              </div>
              <div>
                <dt>Chi nhánh</dt>
                <dd>{detailStaff.branch?.name || branchLabel}</dd>
              </div>
            </dl>
          </div>
        )}
      </StaffDetailModal>
    </section>
  )
}

export default ManagerStaffPage
