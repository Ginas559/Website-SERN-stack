import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  fetchAdminBooks,
  createBook,
  updateBook,
  updateBookStatus,
  invalidateBooks,
} from '../store/slices/bookSlice'
import {
  fetchCategories,
  createCategory,
  updateCategory,
  updateCategoryStatus,
} from '../store/slices/categorySlice'
import AdminBookTable from './AdminBookTable'
import AdminBookModal from './AdminBookModal'
import AdminCategoryTable from './AdminCategoryTable'
import AdminCategoryModal from './AdminCategoryModal'
import AdminOrderTable from './AdminOrderTable'
import AdminPromotionTable from './AdminPromotionTable'
import AdminShippingPolicyCard from './AdminShippingPolicyCard'
import AdminPromotionModal from './AdminPromotionModal'
import AdminFlashSalePanel from './AdminFlashSalePanel'
import AdminUserTable from './AdminUserTable'
import AdminStaffAccountModal from './AdminStaffAccountModal'
import AdminStaffAssignmentModal from './AdminStaffAssignmentModal'
import AdminUserBlockModal from './AdminUserBlockModal'
import AdminUserDetailModal from './AdminUserDetailModal'
import AdminReviewTable from './AdminReviewTable'
import AdminOverviewDashboard from './AdminOverviewDashboard'
import AdminAuditLogTable from './AdminAuditLogTable'
import AdminBranchManagement from './AdminBranchManagement'
import {
  BarChartIcon,
  BookIcon,
  TagIcon,
  PackageIcon,
  TicketIcon,
  UsersIcon,
  MessageSquareIcon,
  ShieldCheckIcon,
} from './common/Icons'
import orderService from '../services/orderService'
import discountService from '../services/discountService'
import userService from '../services/userService'
import branchService from '../services/branchService'
import reviewService from '../services/reviewService'
import { ALLOWED_ADMIN_TABS_BY_ROLE } from '../utils/navigationHistory'
import './AdminDashboard.css'

const ADMIN_NAV_TABS = [
  { key: 'overview', title: 'Tổng quan hệ thống', label: 'Tổng quan', Icon: BarChartIcon, iconSize: 16 },
  { key: 'books', title: 'Quản lý Ấn phẩm Sách', label: 'Quản lý Ấn phẩm Sách', Icon: BookIcon, iconSize: 16 },
  { key: 'categories', title: 'Quản lý Thể loại Sách', label: 'Quản lý Thể loại Sách', Icon: TagIcon, iconSize: 16 },
  { key: 'orders', title: 'Quản lý Đơn hàng', label: 'Quản lý Đơn hàng', Icon: PackageIcon, iconSize: 16 },
  { key: 'promotions', title: 'Quản lý Khuyến mãi', label: 'Quản lý Khuyến mãi', Icon: TicketIcon, iconSize: 16 },
  { key: 'users', title: 'Quản lý Người dùng', label: 'Quản lý Người dùng', Icon: UsersIcon, iconSize: 16 },
  { key: 'branches', title: 'Quản lý Chi nhánh và Tồn kho', label: 'Chi nhánh & tồn kho', Icon: PackageIcon, iconSize: 16 },
  { key: 'reviews', title: 'Quản lý Đánh giá & Bình luận', label: 'Quản lý Đánh giá & Bình luận', Icon: MessageSquareIcon, iconSize: 17 },
  { key: 'audit-logs', title: 'Nhật ký quản trị', label: 'Nhật ký quản trị', Icon: ShieldCheckIcon, iconSize: 16 },
]

const SIDEBAR_SUBTITLE_BY_ROLE = {
  Admin: 'Quản trị hệ thống',
  Manager: 'Quản lý chi nhánh',
  Employee: 'Vận hành chi nhánh',
}

function AdminDashboard({ userRole = 'Admin', activeAdminTab, onAdminTabChange }) {
  const dispatch = useDispatch()
  const {
    adminBooks: books,
    adminTotal: bookTotal,
    adminTotalPages: bookTotalPages,
    adminBooksLoading: booksLoading,
    adminBooksQueryKey,
    adminBooksNeedsReload,
  } = useSelector((state) => state.books)
  const {
    categories,
    loading: categoriesLoading,
  } = useSelector((state) => state.categories)

  const allowedTabs = useMemo(
    () => new Set(ALLOWED_ADMIN_TABS_BY_ROLE[userRole] || ALLOWED_ADMIN_TABS_BY_ROLE.Admin),
    [userRole]
  )
  const isRoleAdmin = userRole === 'Admin'

  const [internalAdminTab, setInternalAdminTab] = useState('overview')
  const requestedAdminTab = activeAdminTab || internalAdminTab
  const adminTab = allowedTabs.has(requestedAdminTab)
    ? requestedAdminTab
    : (ALLOWED_ADMIN_TABS_BY_ROLE[userRole] || ALLOWED_ADMIN_TABS_BY_ROLE.Admin)[0]
  const [bookPage, setBookPage] = useState(1)
  const [bookSearch, setBookSearch] = useState('')
  const [bookStatusFilter, setBookStatusFilter] = useState('all')

  const [categorySearch, setCategorySearch] = useState('')

  const [adminOrders, setAdminOrders] = useState([])
  const [orderTotal, setOrderTotal] = useState(0)
  const [orderPage, setOrderPage] = useState(1)
  const [orderTotalPages, setOrderTotalPages] = useState(1)
  const [orderSearch, setOrderSearch] = useState('')
  const [orderStatusFilter, setOrderStatusFilter] = useState('all')
  const [orderPaymentFilter, setOrderPaymentFilter] = useState('all')
  const [orderDeliveryTypeFilter, setOrderDeliveryTypeFilter] = useState('all')
  const [orderBranchFilter, setOrderBranchFilter] = useState('all')
  const [orderSortBy, setOrderSortBy] = useState('createdAt')
  const [orderSortOrder, setOrderSortOrder] = useState('DESC')
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [orderRefreshTrigger, setOrderRefreshTrigger] = useState(0)
  const [shippers, setShippers] = useState([])
  const [shippersLoading, setShippersLoading] = useState(false)

  const [adminPromotions, setAdminPromotions] = useState([])
  const [promoTotal, setPromoTotal] = useState(0)
  const [promoPage, setPromoPage] = useState(1)
  const [promoTotalPages, setPromoTotalPages] = useState(1)
  const [promoSearch, setPromoSearch] = useState('')
  const [promoStatusFilter, setPromoStatusFilter] = useState('all')
  const [promosLoading, setPromosLoading] = useState(true)
  const [promoRefreshTrigger, setPromoRefreshTrigger] = useState(0)
  const [promoModalOpen, setPromoModalOpen] = useState(false)
  const [promoModalMode, setPromoModalMode] = useState('create')
  const [currentPromo, setCurrentPromo] = useState(null)

  const [adminUsers, setAdminUsers] = useState([])
  const [userTotal, setUserTotal] = useState(0)
  const [userPage, setUserPage] = useState(1)
  const [userTotalPages, setUserTotalPages] = useState(1)
  const [userSearch, setUserSearch] = useState('')
  const [userStatusFilter, setUserStatusFilter] = useState('all')
  const [userRoleFilter, setUserRoleFilter] = useState('all')
  const [userBranchFilter, setUserBranchFilter] = useState('all')
  const [adminBranches, setAdminBranches] = useState([])
  const [adminBranchesLoading, setAdminBranchesLoading] = useState(true)
  const [adminBranchesLoadError, setAdminBranchesLoadError] = useState('')
  const [staffManageTarget, setStaffManageTarget] = useState(null)
  const [userVipFilter, setUserVipFilter] = useState('all')
  const [usersLoading, setUsersLoading] = useState(true)
  const [userRefreshTrigger, setUserRefreshTrigger] = useState(0)
  const [userBlockModalOpen, setUserBlockModalOpen] = useState(false)
  const [userBlockTarget, setUserBlockTarget] = useState(null)
  const [userDetailModalOpen, setUserDetailModalOpen] = useState(false)
  const [userDetailTarget, setUserDetailTarget] = useState(null)
  const [staffAccountModalOpen, setStaffAccountModalOpen] = useState(false)
  const [staffAccountContext, setStaffAccountContext] = useState(null)

  const [adminReviews, setAdminReviews] = useState([])
  const [reviewTotal, setReviewTotal] = useState(0)
  const [reviewPage, setReviewPage] = useState(1)
  const [reviewTotalPages, setReviewTotalPages] = useState(1)
  const [reviewSearch, setReviewSearch] = useState('')
  const [reviewStatusFilter, setReviewStatusFilter] = useState('all')
  const [reviewRateFilter, setReviewRateFilter] = useState('all')
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [reviewRefreshTrigger, setReviewRefreshTrigger] = useState(0)

  const [bookModalOpen, setBookModalOpen] = useState(false)
  const [bookModalMode, setBookModalMode] = useState('create')
  const [currentBook, setCurrentBook] = useState(null)

  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [categoryModalMode, setCategoryModalMode] = useState('create')
  const [currentCategory, setCurrentCategory] = useState(null)

  const loadedOrderKeyRef = useRef(null)
  const loadedPromoKeyRef = useRef(null)
  const loadedUserKeyRef = useRef(null)
  const loadedReviewKeyRef = useRef(null)
  const categoriesPrefetchRef = useRef(false)
  const toastTimerRef = useRef(null)

  const [toast, setToast] = useState(null)
  const [adminDataVersion, setAdminDataVersion] = useState(0)

  const showToast = useCallback((text, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }
    setToast({ text, type })
    toastTimerRef.current = setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 3500)
  }, [])

  useEffect(() => () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }
  }, [])

  const loadAdminBranches = useCallback(async () => {
    setAdminBranchesLoading(true)
    setAdminBranchesLoadError('')
    try {
      const response = await branchService.getAdminBranches()
      setAdminBranches(Array.isArray(response?.data) ? response.data : [])
      setAdminBranchesLoadError('')
    } catch (error) {
      const message = error.response?.data?.message || error.message || 'Không thể tải danh sách chi nhánh.'
      setAdminBranchesLoadError(message)
      showToast(message, 'error')
    } finally {
      setAdminBranchesLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    let isCurrent = true
    branchService.getAdminBranches()
      .then((response) => {
        if (!isCurrent) return
        setAdminBranches(Array.isArray(response?.data) ? response.data : [])
        setAdminBranchesLoadError('')
      })
      .catch((error) => {
        if (!isCurrent) return
        const message = error.response?.data?.message || error.message || 'Không thể tải danh sách chi nhánh.'
        setAdminBranchesLoadError(message)
        showToast(message, 'error')
      })
      .finally(() => {
        if (isCurrent) setAdminBranchesLoading(false)
      })
    return () => { isCurrent = false }
  }, [showToast])

  // KAN-203: server trả đúng 1 chi nhánh cho Manager/Employee → derive bộ lọc chi nhánh mặc định (không setState trong effect)
  const scopedBranch = !isRoleAdmin && adminBranches.length === 1 ? adminBranches[0] : null
  const effectiveOrderBranchFilter = scopedBranch ? String(scopedBranch.id) : orderBranchFilter
  const effectiveUserBranchFilter = scopedBranch ? String(scopedBranch.id) : userBranchFilter

  const fetchBooksData = useCallback((customQuery = null) => {
    const query = customQuery || {
      page: bookPage,
      limit: 10,
      ...(bookSearch.trim() ? { search: bookSearch.trim() } : {}),
      ...(bookStatusFilter === '0' || bookStatusFilter === '1' ? { isDelete: bookStatusFilter } : {}),
    }
    dispatch(fetchAdminBooks(query))
      .unwrap()
      .catch((err) => {
        showToast(err || 'Không thể tải sách.', 'error')
      })
  }, [bookPage, bookSearch, bookStatusFilter, dispatch, showToast])

  const fetchCategoriesData = useCallback(() => {
    dispatch(fetchCategories())
      .unwrap()
      .catch((err) => {
        showToast(err || 'Không thể tải thể loại.', 'error')
      })
  }, [dispatch, showToast])

  useEffect(() => {
    // KAN-203: Manager/Employee bị server chặn 403 với API sách → không gọi khi tab không khả dụng
    if (!allowedTabs.has('books')) return
    const query = {
      page: bookPage,
      limit: 10,
      ...(bookSearch.trim() ? { search: bookSearch.trim() } : {}),
      ...(bookStatusFilter === '0' || bookStatusFilter === '1' ? { isDelete: bookStatusFilter } : {}),
    }
    const queryKey = JSON.stringify(query)
    if (!adminBooksNeedsReload && adminBooksQueryKey === queryKey) return
    fetchBooksData(query)
  }, [adminTab, bookPage, bookSearch, bookStatusFilter, adminBooksQueryKey, adminBooksNeedsReload, fetchBooksData, allowedTabs])

  useEffect(() => {
    if (categoriesPrefetchRef.current) return
    if (!allowedTabs.has('categories')) return
    categoriesPrefetchRef.current = true
    fetchCategoriesData()
  }, [fetchCategoriesData, allowedTabs])

  useEffect(() => {
    let isCurrent = true
    const queryParams = {
      page: orderPage,
      limit: 10,
      ...(orderSearch.trim() ? { search: orderSearch.trim() } : {}),
      ...(orderStatusFilter !== 'all' ? { status: orderStatusFilter } : {}),
      ...(orderPaymentFilter !== 'all' ? { paymentMethod: orderPaymentFilter } : {}),
      ...(orderDeliveryTypeFilter !== 'all' ? { deliveryType: orderDeliveryTypeFilter } : {}),
      ...(effectiveOrderBranchFilter !== 'all' ? { branchId: effectiveOrderBranchFilter } : {}),
      sortBy: orderSortBy,
      sortOrder: orderSortOrder,
    }
    const cacheKey = JSON.stringify({ ...queryParams, refreshTrigger: orderRefreshTrigger })
    if (loadedOrderKeyRef.current === cacheKey) return

    orderService.getAdminOrders(queryParams)
      .then((res) => {
        if (!isCurrent) return
        loadedOrderKeyRef.current = cacheKey
        setAdminOrders(res.orders || res.data?.orders || [])
        setOrderTotal(res.total ?? res.data?.total ?? 0)
        setOrderTotalPages(res.totalPages ?? res.data?.totalPages ?? 1)
        setOrdersLoading(false)
      })
      .catch((err) => {
        if (!isCurrent) return
        setOrdersLoading(false)
        showToast(err.response?.data?.message || err.message || 'Không thể tải danh sách đơn hàng.', 'error')
      })
    return () => {
      isCurrent = false
    }
  }, [adminTab, orderPage, orderSearch, orderStatusFilter, orderPaymentFilter, orderDeliveryTypeFilter, effectiveOrderBranchFilter, orderSortBy, orderSortOrder, orderRefreshTrigger, showToast])

  useEffect(() => {
    if (!allowedTabs.has('promotions')) return undefined
    let isCurrent = true
    const queryParams = {
      page: promoPage,
      limit: 10,
      ...(promoSearch.trim() ? { search: promoSearch.trim() } : {}),
    }
    if (promoStatusFilter === 'deleted') {
      queryParams.isDelete = 1
    } else if (promoStatusFilter !== 'all') {
      queryParams.status = promoStatusFilter
      queryParams.isDelete = 0
    }
    const cacheKey = JSON.stringify({ ...queryParams, refreshTrigger: promoRefreshTrigger })
    if (loadedPromoKeyRef.current === cacheKey) return

    discountService.getAdminDiscounts(queryParams)
      .then((res) => {
        if (!isCurrent) return
        loadedPromoKeyRef.current = cacheKey
        setAdminPromotions(res.discounts || res.data?.discounts || [])
        setPromoTotal(res.total ?? res.data?.total ?? 0)
        setPromoTotalPages(res.totalPages ?? res.data?.totalPages ?? 1)
        setPromosLoading(false)
      })
      .catch((err) => {
        if (!isCurrent) return
        setPromosLoading(false)
        showToast(err.response?.data?.message || err.message || 'Không thể tải danh sách khuyến mãi.', 'error')
      })
    return () => {
      isCurrent = false
    }
  }, [adminTab, promoPage, promoSearch, promoStatusFilter, promoRefreshTrigger, showToast, allowedTabs])

  useEffect(() => {
    if (!allowedTabs.has('users')) return undefined
    let isCurrent = true
    const queryParams = {
      page: userPage,
      limit: 10,
      ...(userSearch.trim() ? { search: userSearch.trim() } : {}),
      ...(userStatusFilter !== 'all' ? { isDelete: userStatusFilter } : {}),
      ...(userRoleFilter === 'admin' ? { role: 'Admin' } : userRoleFilter === 'customer' ? { role: 'Customer' } : userRoleFilter === 'shipper' ? { role: 'Shipper' } : userRoleFilter === 'manager' ? { role: 'Manager' } : userRoleFilter === 'employee' ? { role: 'Employee' } : {}),
      ...(effectiveUserBranchFilter !== 'all' ? { branchId: effectiveUserBranchFilter } : {}),
      ...(userVipFilter !== 'all' ? { isVip: userVipFilter } : {}),
    }
    const cacheKey = JSON.stringify({ ...queryParams, refreshTrigger: userRefreshTrigger })
    if (loadedUserKeyRef.current === cacheKey) return

    userService.getAdminUsers(queryParams)
      .then((res) => {
        if (!isCurrent) return
        loadedUserKeyRef.current = cacheKey
        setAdminUsers(res.users || res.data?.users || [])
        setUserTotal(res.total ?? res.data?.total ?? 0)
        setUserTotalPages(res.totalPages ?? res.data?.totalPages ?? 1)
        setUsersLoading(false)
      })
      .catch((err) => {
        if (!isCurrent) return
        setUsersLoading(false)
        showToast(err.response?.data?.message || err.message || 'Không thể tải danh sách người dùng.', 'error')
      })
    return () => {
      isCurrent = false
    }
  }, [adminTab, userPage, userSearch, userStatusFilter, userRoleFilter, effectiveUserBranchFilter, userVipFilter, userRefreshTrigger, showToast, allowedTabs])

  useEffect(() => {
    if (!allowedTabs.has('reviews')) return undefined
    let isCurrent = true
    const queryParams = {
      page: reviewPage,
      limit: 10,
      ...(reviewSearch.trim() ? { search: reviewSearch.trim() } : {}),
      ...(reviewStatusFilter !== 'all' && Number.isInteger(Number(reviewStatusFilter)) ? { isDelete: Number(reviewStatusFilter) } : {}),
      ...(reviewRateFilter === 'discussion' ? { rate: 'discussion' } : (reviewRateFilter !== 'all' && Number.isInteger(Number(reviewRateFilter)) ? { rate: Number(reviewRateFilter) } : {})),
    }
    const cacheKey = JSON.stringify({ ...queryParams, refreshTrigger: reviewRefreshTrigger })
    if (loadedReviewKeyRef.current === cacheKey) return

    reviewService.adminGetReviews(queryParams)
      .then((res) => {
        if (!isCurrent) return
        loadedReviewKeyRef.current = cacheKey
        setAdminReviews(res.comments || res.data?.comments || [])
        setReviewTotal(res.total ?? res.data?.total ?? 0)
        setReviewTotalPages(res.totalPages ?? res.data?.totalPages ?? 1)
        setReviewsLoading(false)
      })
      .catch((err) => {
        if (!isCurrent) return
        setReviewsLoading(false)
        showToast(err.message || 'Không thể tải danh sách đánh giá.', 'error')
      })
    return () => {
      isCurrent = false
    }
  }, [adminTab, reviewPage, reviewSearch, reviewStatusFilter, reviewRateFilter, reviewRefreshTrigger, showToast, allowedTabs])

  const handleSelectAdminTab = useCallback((targetTab) => {
    if (!allowedTabs.has(targetTab)) return
    if (targetTab === adminTab) return
    if (targetTab === 'orders' && !loadedOrderKeyRef.current) setOrdersLoading(true)
    if (targetTab === 'promotions' && !loadedPromoKeyRef.current) setPromosLoading(true)
    if (targetTab === 'users' && !loadedUserKeyRef.current) setUsersLoading(true)
    if (targetTab === 'reviews' && !loadedReviewKeyRef.current) setReviewsLoading(true)
    if (onAdminTabChange) {
      onAdminTabChange(targetTab)
    } else {
      setInternalAdminTab(targetTab)
    }
  }, [adminTab, onAdminTabChange, allowedTabs])

  const handleBookSearchChange = (value) => {
    setBookSearch(value)
    setBookPage(1)
  }

  const handleBookStatusChange = (value) => {
    setBookStatusFilter(value)
    setBookPage(1)
  }

  const handleBookPageChange = (nextPage) => {
    setBookPage(nextPage)
  }

  const handleResetBookFilters = useCallback(() => {
    setBookSearch('')
    setBookStatusFilter('all')
    setBookPage(1)
  }, [])

  const handleResetCategoryFilters = useCallback(() => {
    setCategorySearch('')
  }, [])

  const handleSaveBook = async (payload, bookId, imageFile) => {
    if (bookId) {
      await dispatch(updateBook({ id: bookId, data: payload, imageFile })).unwrap()
      showToast('Cập nhật ấn phẩm thành công!')
      setAdminDataVersion((prev) => prev + 1)
    } else {
      await dispatch(createBook({ data: payload, imageFile })).unwrap()
      showToast('Thêm ấn phẩm mới thành công!')
      setAdminDataVersion((prev) => prev + 1)
      setBookPage(1)
      fetchBooksData({
        page: 1,
        limit: 10,
        ...(bookSearch.trim() ? { search: bookSearch.trim() } : {}),
        ...(bookStatusFilter === '0' || bookStatusFilter === '1' ? { isDelete: bookStatusFilter } : {}),
      })
      return
    }
    fetchBooksData()
  }

  const handleToggleBookStatus = async (book) => {
    const nextStatus = book.isDelete ? 0 : 1
    try {
      await dispatch(updateBookStatus({ id: book.id, isDelete: nextStatus })).unwrap()
      showToast(nextStatus === 1 ? 'Đã ẩn ấn phẩm khỏi cửa hàng.' : 'Đã khôi phục ấn phẩm mở bán.')
      setAdminDataVersion((prev) => prev + 1)
      fetchBooksData()
    } catch (err) {
      showToast(err.message || err || 'Lỗi khi cập nhật trạng thái sách.', 'error')
      if (err?.response?.status === 409 || String(err?.message || err).includes('thay đổi')) {
        fetchBooksData()
      }
    }
  }

  const handleSaveCategory = async (payload, categoryId, imageFile) => {
    if (categoryId) {
      await dispatch(updateCategory({ id: categoryId, data: payload, imageFile })).unwrap()
      showToast('Cập nhật thể loại thành công!')
    } else {
      await dispatch(createCategory({ data: payload, imageFile })).unwrap()
      showToast('Thêm thể loại mới thành công!')
    }
    setAdminDataVersion((prev) => prev + 1)
    fetchCategoriesData()
  }

  const handleToggleCategoryStatus = async (category) => {
    const nextStatus = category.isDelete ? 0 : 1
    try {
      await dispatch(updateCategoryStatus({ id: category.id, isDelete: nextStatus })).unwrap()
      showToast(nextStatus === 1 ? 'Đã ẩn thể loại.' : 'Đã khôi phục thể loại.')
      setAdminDataVersion((prev) => prev + 1)
      fetchCategoriesData()
    } catch (err) {
      showToast(err.message || err || 'Lỗi khi cập nhật trạng thái thể loại.', 'error')
      if (err?.response?.status === 409 || String(err?.message || err).includes('thay đổi')) {
        fetchCategoriesData()
      }
    }
  }

  const handleUpdateOrderStatus = useCallback(async (orderId, payload, legacyNote) => {
    try {
      const body = typeof payload === 'object' && payload !== null
        ? payload
        : { status: payload, note: legacyNote }
      // KAN-203: Manager/Employee đổi trạng thái qua route admin có ép chi nhánh
      if (isRoleAdmin) await orderService.updateOrderStatus(orderId, body)
      else await orderService.updateAdminOrderStatus(orderId, body)
      dispatch(invalidateBooks())
      showToast('Cập nhật trạng thái đơn hàng thành công!')
      setAdminDataVersion((prev) => prev + 1)
      setOrdersLoading(true)
      setOrderRefreshTrigger((prev) => prev + 1)
    } catch (err) {
      showToast(err.message || 'Lỗi khi cập nhật trạng thái đơn hàng.', 'error')
      if (err?.response?.status === 409 || String(err?.message || '').includes('thay đổi')) {
        setOrderRefreshTrigger((prev) => prev + 1)
      }
      throw err
    }
  }, [dispatch, showToast, isRoleAdmin])

  const loadShippers = useCallback(async () => {
    if (shippersLoading || shippers.length > 0) return
    setShippersLoading(true)
    try {
      const response = await userService.getAdminUsers({ role: 'Shipper', isDelete: 0, page: 1, limit: 100, sortBy: 'full_name', sortOrder: 'ASC' })
      setShippers(response.users || response.data?.users || [])
    } catch (error) {
      showToast(error.message || 'Không thể tải danh sách shipper.', 'error')
    } finally {
      setShippersLoading(false)
    }
  }, [shippersLoading, shippers.length, showToast])

  const handleAssignOrder = useCallback(async (orderId, payload) => {
    try {
      // KAN-203: Manager phân công shipper qua route admin có ép chi nhánh
      if (isRoleAdmin) await orderService.assignOrderToShipper(orderId, payload)
      else await orderService.assignAdminOrderToShipper(orderId, payload)
      showToast('Phân công shipper thành công!')
      setOrdersLoading(true)
      setOrderRefreshTrigger((prev) => prev + 1)
    } catch (error) {
      showToast(error.message || 'Không thể phân công shipper.', 'error')
      if (error?.response?.status === 409 || String(error?.message || '').includes('đã có')) setOrderRefreshTrigger((prev) => prev + 1)
      throw error
    }
  }, [showToast, isRoleAdmin])

  const handleOrderSearchChange = useCallback((val) => {
    if (val === orderSearch && orderPage === 1) return
    setOrdersLoading(true)
    setOrderSearch(val)
    setOrderPage(1)
  }, [orderSearch, orderPage])

  const handleOrderStatusChange = useCallback((val) => {
    if (val === orderStatusFilter && orderPage === 1) return
    setOrdersLoading(true)
    setOrderStatusFilter(val)
    setOrderPage(1)
  }, [orderStatusFilter, orderPage])

  const handleOrderPaymentChange = useCallback((val) => {
    if (val === orderPaymentFilter && orderPage === 1) return
    setOrdersLoading(true)
    setOrderPaymentFilter(val)
    setOrderPage(1)
  }, [orderPaymentFilter, orderPage])

  const handleOrderDeliveryTypeChange = useCallback((val) => {
    if (val === orderDeliveryTypeFilter && orderPage === 1) return
    setOrdersLoading(true)
    setOrderDeliveryTypeFilter(val)
    setOrderPage(1)
  }, [orderDeliveryTypeFilter, orderPage])

  const handleOrderBranchChange = useCallback((val) => {
    if (val === orderBranchFilter && orderPage === 1) return
    setOrdersLoading(true)
    setOrderBranchFilter(val)
    setOrderPage(1)
  }, [orderBranchFilter, orderPage])

  const handleOrderPageChange = useCallback((nextPage) => {
    if (nextPage === orderPage) return
    setOrdersLoading(true)
    setOrderPage(nextPage)
  }, [orderPage])

  const handleOrderSortChange = useCallback((field) => {
    setOrdersLoading(true)
    if (orderSortBy === field) {
      setOrderSortOrder((prev) => (prev.toUpperCase() === 'ASC' ? 'DESC' : 'ASC'))
    } else {
      setOrderSortBy(field)
      setOrderSortOrder(field === 'createdAt' || field === 'total' || field === 'total_quantity' ? 'DESC' : 'ASC')
    }
    setOrderPage(1)
  }, [orderSortBy])

  const handleResetOrderFilters = useCallback(() => {
    const hasChanges =
      orderSearch !== '' ||
      orderStatusFilter !== 'all' ||
      orderPaymentFilter !== 'all' ||
      orderDeliveryTypeFilter !== 'all' ||
      orderBranchFilter !== 'all' ||
      orderSortBy !== 'createdAt' ||
      orderSortOrder !== 'DESC' ||
      orderPage !== 1
    if (!hasChanges) return
    setOrdersLoading(true)
    setOrderSearch('')
    setOrderStatusFilter('all')
    setOrderPaymentFilter('all')
    setOrderDeliveryTypeFilter('all')
    setOrderBranchFilter('all')
    setOrderSortBy('createdAt')
    setOrderSortOrder('DESC')
    setOrderPage(1)
  }, [orderSearch, orderStatusFilter, orderPaymentFilter, orderDeliveryTypeFilter, orderBranchFilter, orderSortBy, orderSortOrder, orderPage])

  const handlePromoSearchChange = useCallback((val) => {
    if (val === promoSearch && promoPage === 1) return
    setPromosLoading(true)
    setPromoSearch(val)
    setPromoPage(1)
  }, [promoSearch, promoPage])

  const handlePromoStatusChange = useCallback((val) => {
    if (val === promoStatusFilter && promoPage === 1) return
    setPromosLoading(true)
    setPromoStatusFilter(val)
    setPromoPage(1)
  }, [promoStatusFilter, promoPage])

  const handlePromoPageChange = useCallback((nextPage) => {
    if (nextPage === promoPage) return
    setPromosLoading(true)
    setPromoPage(nextPage)
  }, [promoPage])

  const handleResetPromoFilters = useCallback(() => {
    const hasChanges = promoSearch !== '' || promoStatusFilter !== 'all' || promoPage !== 1
    if (!hasChanges) return
    setPromosLoading(true)
    setPromoSearch('')
    setPromoStatusFilter('all')
    setPromoPage(1)
  }, [promoSearch, promoStatusFilter, promoPage])

  const handleSavePromotion = useCallback(async (payload, promoId) => {
    if (promoId) {
      await discountService.updateDiscount(promoId, payload)
      showToast('Cập nhật mã khuyến mãi thành công!')
      setAdminDataVersion((prev) => prev + 1)
    } else {
      await discountService.createDiscount(payload)
      showToast('Thêm mã khuyến mãi mới thành công!')
      setAdminDataVersion((prev) => prev + 1)
      setPromoPage(1)
    }
    setPromosLoading(true)
    setPromoRefreshTrigger((prev) => prev + 1)
  }, [showToast])

  const handleTogglePromotionStatus = useCallback(async (promo) => {
    const nextStatus = promo.isDelete ? 0 : 1
    try {
      await discountService.changeDiscountStatus(promo.id, nextStatus)
      showToast(nextStatus === 1 ? 'Đã ẩn mã khuyến mãi.' : 'Đã khôi phục mã khuyến mãi.')
      setAdminDataVersion((prev) => prev + 1)
      setPromosLoading(true)
      setPromoRefreshTrigger((prev) => prev + 1)
    } catch (err) {
      showToast(err.message || 'Lỗi khi cập nhật trạng thái khuyến mãi.', 'error')
      if (err?.response?.status === 409 || String(err?.message || '').includes('thay đổi')) {
        setPromoRefreshTrigger((prev) => prev + 1)
      }
    }
  }, [showToast])

  const handleUserSearchChange = useCallback((val) => {
    if (val === userSearch && userPage === 1) return
    setUsersLoading(true)
    setUserSearch(val)
    setUserPage(1)
  }, [userSearch, userPage])

  const handleUserStatusChange = useCallback((val) => {
    if (val === userStatusFilter && userPage === 1) return
    setUsersLoading(true)
    setUserStatusFilter(val)
    setUserPage(1)
  }, [userStatusFilter, userPage])

  const handleUserRoleChange = useCallback((val) => {
    if (val === userRoleFilter && userPage === 1) return
    setUsersLoading(true)
    setUserRoleFilter(val)
    setUserPage(1)
  }, [userRoleFilter, userPage])

  const handleUserBranchChange = useCallback((val) => {
    if (val === userBranchFilter && userPage === 1) return
    setUsersLoading(true)
    setUserBranchFilter(val)
    setUserPage(1)
  }, [userBranchFilter, userPage])

  const handleUserVipChange = useCallback((val) => {
    if (val === userVipFilter && userPage === 1) return
    setUsersLoading(true)
    setUserVipFilter(val)
    setUserPage(1)
  }, [userVipFilter, userPage])

  const handleUserPageChange = useCallback((nextPage) => {
    if (nextPage === userPage) return
    setUsersLoading(true)
    setUserPage(nextPage)
  }, [userPage])

  const handleResetUserFilters = useCallback(() => {
    const hasChanges =
      userSearch !== '' ||
      userStatusFilter !== 'all' ||
      userRoleFilter !== 'all' ||
      userBranchFilter !== 'all' ||
      userVipFilter !== 'all' ||
      userPage !== 1
    if (!hasChanges) return
    setUsersLoading(true)
    setUserSearch('')
    setUserStatusFilter('all')
    setUserRoleFilter('all')
    setUserBranchFilter('all')
    setUserVipFilter('all')
    setUserPage(1)
  }, [userSearch, userStatusFilter, userRoleFilter, userBranchFilter, userVipFilter, userPage])

  const handleConfirmBlockUser = useCallback(async (userId, reason) => {
    await userService.blockUser(userId, { blockReason: reason })
    showToast('Đã khóa tài khoản người dùng thành công.')
    setAdminDataVersion((prev) => prev + 1)
    setUsersLoading(true)
    setUserRefreshTrigger((prev) => prev + 1)
  }, [showToast])

  const handleManageStaff = useCallback(async (action, user, payload) => {
    if (action === 'transfer') await userService.transferStaffBranch(user.id, payload)
    else await userService.changeStaffRole(user.id, payload)
    showToast(action === 'transfer' ? 'Điều chuyển nhân viên thành công.' : 'Cập nhật vai trò nhân viên thành công.')
    setAdminDataVersion((prev) => prev + 1)
    setStaffManageTarget(null)
    setUsersLoading(true)
    setUserRefreshTrigger((prev) => prev + 1)
  }, [showToast])

  const handleCreateStaffAccount = useCallback(async (formData) => {
    const result = await userService.createStaffAccount(formData)
    showToast(
      result?.status === 'pending_verification'
        ? 'Tài khoản đã được tạo, đang chờ xác minh email. OTP đã được gửi đến nhân viên.'
        : result?.message || 'Tạo tài khoản nhân viên thành công.'
    )
    setUsersLoading(true)
    setUserPage(1)
    setUserRefreshTrigger((prev) => prev + 1)
    setAdminDataVersion((prev) => prev + 1)
  }, [showToast])

  const handleRestoreUser = useCallback(async (user) => {
    try {
      await userService.restoreUser(user.id)
      showToast('Đã mở khóa tài khoản người dùng thành công.')
      setAdminDataVersion((prev) => prev + 1)
      setUsersLoading(true)
      setUserRefreshTrigger((prev) => prev + 1)
    } catch (err) {
      showToast(err.message || 'Lỗi khi mở khóa người dùng.', 'error')
      if (err?.response?.status === 409 || String(err?.message || '').includes('thay đổi')) {
        setUserRefreshTrigger((prev) => prev + 1)
      }
    }
  }, [showToast])

  const handleReviewSearchChange = useCallback((val) => {
    if (val === reviewSearch && reviewPage === 1) return
    setReviewsLoading(true)
    setReviewSearch(val)
    setReviewPage(1)
  }, [reviewSearch, reviewPage])

  const handleReviewStatusChange = useCallback((val) => {
    if (val === reviewStatusFilter && reviewPage === 1) return
    setReviewsLoading(true)
    setReviewStatusFilter(val)
    setReviewPage(1)
  }, [reviewStatusFilter, reviewPage])

  const handleReviewRateChange = useCallback((val) => {
    if (val === reviewRateFilter && reviewPage === 1) return
    setReviewsLoading(true)
    setReviewRateFilter(val)
    setReviewPage(1)
  }, [reviewRateFilter, reviewPage])

  const handleReviewPageChange = useCallback((nextPage) => {
    if (nextPage === reviewPage) return
    setReviewsLoading(true)
    setReviewPage(nextPage)
  }, [reviewPage])

  const handleResetReviewFilters = useCallback(() => {
    const hasChanges =
      reviewSearch !== '' ||
      reviewStatusFilter !== 'all' ||
      reviewRateFilter !== 'all' ||
      reviewPage !== 1
    if (!hasChanges) return
    setReviewsLoading(true)
    setReviewSearch('')
    setReviewStatusFilter('all')
    setReviewRateFilter('all')
    setReviewPage(1)
  }, [reviewSearch, reviewStatusFilter, reviewRateFilter, reviewPage])

  const handleToggleReviewStatus = useCallback(async (review) => {
    const nextStatus = review.isDelete ? 0 : 1
    try {
      await reviewService.adminChangeReviewStatus(review.id, nextStatus)
      showToast(nextStatus === 1 ? 'Đã ẩn bình luận/đánh giá vi phạm.' : 'Đã khôi phục bình luận/đánh giá.')
      setAdminDataVersion((prev) => prev + 1)
      setReviewsLoading(true)
      setReviewRefreshTrigger((prev) => prev + 1)
    } catch (err) {
      showToast(err.message || 'Lỗi khi cập nhật trạng thái đánh giá.', 'error')
      if (err?.response?.status === 409 || String(err?.message || '').includes('thay đổi')) {
        setReviewRefreshTrigger((prev) => prev + 1)
      }
      throw err
    }
  }, [showToast])

  const activeCategories = useMemo(() => categories.filter((c) => !c.isDelete), [categories])
  const tabHeader = useMemo(() => {
    switch (adminTab) {
      case 'books':
        return { title: 'Ấn phẩm sách', stats: [{ label: 'Ấn phẩm', value: bookTotal }] }
      case 'categories':
        return {
          title: 'Thể loại sách',
          stats: [
            { label: 'Thể loại', value: categories.length },
            { label: 'Đang hoạt động', value: activeCategories.length, success: true }
          ]
        }
      case 'orders':
        return { title: 'Đơn hàng', stats: [{ label: 'Đơn hàng', value: orderTotal }] }
      case 'promotions':
        return { title: 'Khuyến mãi', stats: [{ label: 'Mã khuyến mãi', value: promoTotal }] }
      case 'users':
        return { title: 'Người dùng', stats: [{ label: 'Người dùng', value: userTotal }] }
      case 'branches':
        return { title: 'Chi nhánh & tồn kho', stats: [{ label: 'Chi nhánh', value: adminBranches.length }] }
      case 'reviews':
        return { title: 'Đánh giá & bình luận', stats: [{ label: 'Đánh giá & bình luận', value: reviewTotal }] }
      case 'audit-logs':
        return { title: 'Nhật ký quản trị', stats: [] }
      default:
        return { title: 'Tổng quan', stats: [] }
    }
  }, [adminTab, bookTotal, categories.length, activeCategories.length, orderTotal, promoTotal, userTotal, adminBranches.length, reviewTotal])

  return (
    <div className="admin-container">
      {toast && (
        <div className={`admin-toast ${toast.type}`}>
          {toast.text}
        </div>
      )}

      <div className="admin-layout">
        <aside className="admin-sidebar">
          <div className="admin-sidebar-brand">
            <span className="admin-sidebar-mark">B</span>
            <div>
              <strong>BookWeb</strong>
              <span>{SIDEBAR_SUBTITLE_BY_ROLE[userRole] || SIDEBAR_SUBTITLE_BY_ROLE.Admin}</span>
            </div>
          </div>
          <div className="admin-sidebar-label">Điều hướng</div>
          <nav className="admin-navigation-tabs" aria-label="Điều hướng quản trị">
            {ADMIN_NAV_TABS.filter((navTab) => allowedTabs.has(navTab.key)).map((navTab) => (
              <button
                key={navTab.key}
                type="button"
                className={`admin-nav-tab ${adminTab === navTab.key ? 'active' : ''}`}
                title={navTab.title}
                onClick={() => handleSelectAdminTab(navTab.key)}
              >
                <navTab.Icon size={navTab.iconSize} />
                <span>{navTab.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <main className="admin-main-content">
          <div className="admin-header">
            <h1 className="admin-title">{tabHeader.title}</h1>
            {tabHeader.stats.length > 0 && (
              <div className="admin-stat-chips">
                {tabHeader.stats.map((stat) => (
                  <span className="admin-stat-chip" key={stat.label}>
                    {stat.label}
                    <strong className={stat.success ? 'is-success' : undefined}>{stat.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <section className="admin-management-content">
          {adminTab === 'overview' ? (
        <AdminOverviewDashboard
          onNavigateTab={handleSelectAdminTab}
          refreshKey={adminDataVersion}
          branches={adminBranches}
          branchScoped={!isRoleAdmin}
          scopedBranch={scopedBranch}
        />
      ) : adminTab === 'audit-logs' ? (
        <AdminAuditLogTable />
      ) : adminTab === 'books' ? (
        <AdminBookTable
          books={books}
          total={bookTotal}
          page={bookPage}
          totalPages={bookTotalPages}
          loading={booksLoading}
          search={bookSearch}
          statusFilter={bookStatusFilter}
          onSearchChange={handleBookSearchChange}
          onStatusFilterChange={handleBookStatusChange}
          onResetFilters={handleResetBookFilters}
          onPageChange={handleBookPageChange}
          onOpenCreate={() => {
            setCurrentBook(null)
            setBookModalMode('create')
            setBookModalOpen(true)
          }}
          onOpenEdit={(book) => {
            setCurrentBook(book)
            setBookModalMode('edit')
            setBookModalOpen(true)
          }}
          onToggleStatus={handleToggleBookStatus}
        />
      ) : adminTab === 'categories' ? (
        <AdminCategoryTable
          categories={categories}
          loading={categoriesLoading}
          search={categorySearch}
          onSearchChange={(value) => setCategorySearch(value)}
          onResetFilters={handleResetCategoryFilters}
          onOpenCreate={() => {
            setCurrentCategory(null)
            setCategoryModalMode('create')
            setCategoryModalOpen(true)
          }}
          onOpenEdit={(category) => {
            setCurrentCategory(category)
            setCategoryModalMode('edit')
            setCategoryModalOpen(true)
          }}
          onToggleStatus={handleToggleCategoryStatus}
        />
      ) : adminTab === 'orders' ? (
        <AdminOrderTable
          orders={adminOrders}
          total={orderTotal}
          page={orderPage}
          totalPages={orderTotalPages}
          loading={ordersLoading}
          search={orderSearch}
          statusFilter={orderStatusFilter}
          paymentMethodFilter={orderPaymentFilter}
          deliveryTypeFilter={orderDeliveryTypeFilter}
          branchFilter={effectiveOrderBranchFilter}
          branches={adminBranches}
          onBranchFilterChange={handleOrderBranchChange}
          sortBy={orderSortBy}
          sortOrder={orderSortOrder}
          onSearchChange={handleOrderSearchChange}
          onStatusFilterChange={handleOrderStatusChange}
          onPaymentMethodFilterChange={handleOrderPaymentChange}
          onDeliveryTypeFilterChange={handleOrderDeliveryTypeChange}
          onSortChange={handleOrderSortChange}
          onResetFilters={handleResetOrderFilters}
          onPageChange={handleOrderPageChange}
          onUpdateStatus={handleUpdateOrderStatus}
          userRole={userRole}
          branchScoped={!isRoleAdmin}
          shippers={shippers}
          shippersLoading={shippersLoading}
          onLoadShippers={loadShippers}
          onAssignOrder={handleAssignOrder}
        />
      ) : adminTab === 'promotions' ? (
        <>
          <AdminShippingPolicyCard onShowToast={showToast} />
          <AdminFlashSalePanel onShowToast={showToast} />
          <AdminPromotionTable
          promotions={adminPromotions}
          total={promoTotal}
          page={promoPage}
          totalPages={promoTotalPages}
          loading={promosLoading}
          search={promoSearch}
          statusFilter={promoStatusFilter}
          onSearchChange={handlePromoSearchChange}
          onStatusFilterChange={handlePromoStatusChange}
          onResetFilters={handleResetPromoFilters}
          onPageChange={handlePromoPageChange}
          onOpenCreate={() => {
            setCurrentPromo(null)
            setPromoModalMode('create')
            setPromoModalOpen(true)
          }}
          onOpenEdit={(promo) => {
            setCurrentPromo(promo)
            setPromoModalMode('edit')
            setPromoModalOpen(true)
          }}
            onToggleStatus={handleTogglePromotionStatus}
          />
        </>
      ) : adminTab === 'branches' ? (
        <AdminBranchManagement
          userRole={userRole}
          readOnlyInventory={userRole === 'Employee'}
          branches={adminBranches}
          loading={adminBranchesLoading}
          loadError={adminBranchesLoadError}
          onRetryLoad={loadAdminBranches}
          onCreate={async (payload) => {
            await branchService.createAdminBranch(payload)
            await loadAdminBranches()
            setAdminDataVersion((prev) => prev + 1)
            showToast('Tạo chi nhánh thành công. Chi nhánh mới chưa được kích hoạt.')
          }}
          onUpdate={async (branchId, payload) => {
            await branchService.updateAdminBranch(branchId, payload)
            await loadAdminBranches()
            setAdminDataVersion((prev) => prev + 1)
            showToast(payload.isActive === undefined ? 'Cập nhật chi nhánh thành công.' : payload.isActive ? 'Đã gửi yêu cầu kích hoạt chi nhánh.' : 'Đã ngừng hoạt động chi nhánh.')
          }}
          onDelete={async (branchId) => {
            await branchService.deleteAdminBranch(branchId)
            await loadAdminBranches()
            setAdminDataVersion((prev) => prev + 1)
            showToast('Xóa chi nhánh thành công.')
          }}
          onError={(message) => showToast(message, 'error')}
          onNotice={(message) => showToast(message)}
          onCreateManager={(branch) => {
            setStaffAccountContext({ branchId: branch.id, branchName: branch.name })
            setStaffAccountModalOpen(true)
          }}
        />
      ) : adminTab === 'users' ? (
        <AdminUserTable
          users={adminUsers}
          userRole={userRole}
          branchScoped={!isRoleAdmin}
          total={userTotal}
          page={userPage}
          totalPages={userTotalPages}
          loading={usersLoading}
          search={userSearch}
          statusFilter={userStatusFilter}
          roleFilter={userRoleFilter}
          vipFilter={userVipFilter}
          branchFilter={effectiveUserBranchFilter}
          branches={adminBranches}
          onSearchChange={handleUserSearchChange}
          onStatusFilterChange={handleUserStatusChange}
          onRoleFilterChange={handleUserRoleChange}
          onVipFilterChange={handleUserVipChange}
          onBranchFilterChange={handleUserBranchChange}
          onResetFilters={handleResetUserFilters}
          onPageChange={handleUserPageChange}
          onOpenStaffCreate={() => {
            setStaffAccountContext(null)
            setStaffAccountModalOpen(true)
          }}
          onViewDetail={(user) => {
            setUserDetailTarget(user)
            setUserDetailModalOpen(true)
          }}
          onRequestBlock={(user) => {
            setUserBlockTarget(user)
            setUserBlockModalOpen(true)
          }}
          onManageStaff={(user) => setStaffManageTarget(user)}
          onRestoreUser={handleRestoreUser}
        />
      ) : (
        <AdminReviewTable
          reviews={adminReviews}
          total={reviewTotal}
          page={reviewPage}
          totalPages={reviewTotalPages}
          loading={reviewsLoading}
          search={reviewSearch}
          statusFilter={reviewStatusFilter}
          rateFilter={reviewRateFilter}
          onSearchChange={handleReviewSearchChange}
          onStatusFilterChange={handleReviewStatusChange}
          onRateFilterChange={handleReviewRateChange}
          onResetFilters={handleResetReviewFilters}
          onPageChange={handleReviewPageChange}
          onToggleStatus={handleToggleReviewStatus}
        />
          )}
          </section>
        </main>
      </div>

      <AdminBookModal
        isOpen={adminTab === 'books' && bookModalOpen}
        mode={bookModalMode}
        book={currentBook}
        categories={activeCategories}
        onClose={() => setBookModalOpen(false)}
        onSave={handleSaveBook}
      />

      <AdminCategoryModal
        isOpen={adminTab === 'categories' && categoryModalOpen}
        mode={categoryModalMode}
        category={currentCategory}
        onClose={() => setCategoryModalOpen(false)}
        onSave={handleSaveCategory}
      />

      <AdminPromotionModal
        isOpen={adminTab === 'promotions' && promoModalOpen}
        mode={promoModalMode}
        promotion={currentPromo}
        onClose={() => setPromoModalOpen(false)}
        onSave={handleSavePromotion}
      />

      <AdminUserBlockModal
        isOpen={adminTab === 'users' && userBlockModalOpen}
        user={userBlockTarget}
        onClose={() => {
          setUserBlockModalOpen(false)
          setUserBlockTarget(null)
        }}
        onConfirmBlock={handleConfirmBlockUser}
      />

      <AdminUserDetailModal
        isOpen={adminTab === 'users' && userDetailModalOpen}
        user={userDetailTarget}
        onClose={() => {
          setUserDetailModalOpen(false)
          setUserDetailTarget(null)
        }}
      />

      {(adminTab === 'users' || adminTab === 'branches') && staffAccountModalOpen && (
        <AdminStaffAccountModal
          isOpen
          onClose={() => {
            setStaffAccountModalOpen(false)
            setStaffAccountContext(null)
          }}
          onSubmit={async (formData) => {
            await handleCreateStaffAccount(formData)
            if (staffAccountContext) await loadAdminBranches()
          }}
          initialRole={staffAccountContext ? 'Manager' : undefined}
          initialBranchId={staffAccountContext?.branchId}
          notice={staffAccountContext
            ? `Chi nhánh “${staffAccountContext.branchName}” chưa có Manager đã xác minh OTP nên chưa kích hoạt được. Tạo tài khoản ở đây, sau đó nhân viên nhập OTP rồi quay lại mục Chi nhánh để kích hoạt.`
            : undefined}
        />
      )}

      {adminTab === 'users' && staffManageTarget && (
        <AdminStaffAssignmentModal
          key={staffManageTarget.id}
          isOpen
          user={staffManageTarget}
          branches={adminBranches}
          onClose={() => setStaffManageTarget(null)}
          onSubmit={(action, payload) => handleManageStaff(action, staffManageTarget, payload)}
        />
      )}
    </div>
  )
}

export default AdminDashboard
