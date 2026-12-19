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

function canMessageStaff(staff, navigateTo) {
  return staff.role === 'Employee' && Boolean(staff.isVerified) && typeof navigateTo === 'function'
}

function ManagerStaffPage({ navigateTo = null }) {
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

  const handleOpenChat = async (staff) => {
    if (openingChatUserId) return
    setOpeningChatUserId(staff.id)
    setChatError('')
    try {
      await chatService.openDirectConversation(staff.id)
      navigateTo({ tab: 'chat' })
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

  const visibleUsers = useMemo(() => {
    if (roleFilter === 'all') return result.users
    return result.users.filter((staff) => staff.role === roleFilter)
  }, [result.users, roleFilter])

  return (
    <section className="manager-staff-page" aria-labelledby="manager-staff-title">
      <StaffWorkspaceHeader
        eyebrow="QUẢN LÝ NHÂN SỰ"
        title="Danh sách nhân viên"
        titleId="manager-staff-title"
        description={`Danh sách Employee và Shipper thuộc phạm vi ${branchLabel}.`}
        stats={pageStats}
        actions={(
          <>
            <button type="button" className="manager-staff-action" onClick={() => setRetryCount((count) => count + 1)}>
              <MaterialCommunityIcon name="refresh" size={15} />
              Làm mới
            </button>
            {typeof navigateTo === 'function' && (
              <button type="button" className="manager-staff-action" onClick={() => navigateTo({ tab: 'chat' })}>
                <MaterialCommunityIcon name="message" size={15} />
                Chat với Admin
              </button>
            )}
          </>
        )}
      />

      <div className="manager-staff-toolbar">
        <div className="manager-staff-toolbar__search">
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

      <div className="manager-staff-table-wrap" aria-busy={loading}>
        <table className="manager-staff-table">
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
                  <div className="manager-staff-row-actions">
                    <button type="button" className="manager-staff-detail-button" onClick={() => setDetailStaff(staff)}>
                      <MaterialCommunityIcon name="eye-outline" size={15} />
                      Xem chi tiết
                    </button>
                    {canMessageStaff(staff, navigateTo) && (
                      <button
                        type="button"
                        className="manager-staff-chat-button"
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
