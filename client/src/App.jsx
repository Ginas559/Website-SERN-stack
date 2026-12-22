import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import debounce from 'lodash.debounce'
import './App.css'
import './components/BooksPage.css'
import BookList from './components/BookList'
import BookDetail from './components/BookDetail'
import AdminDashboard from './components/AdminDashboard'
import CartPage from './components/CartPage'
import WishlistPage from './components/WishlistPage'
import CheckoutPage from './components/CheckoutPage'
import PaymentResult from './components/PaymentResult'
import OrderHistoryPage from './components/OrderHistoryPage'
import UserProfile from './components/UserProfile'
import ShipperAssignments from './components/ShipperAssignments'
import ChatWorkspace from './components/ChatWorkspace'
import CommunityPage from './components/CommunityPage'
import HomePage from './components/HomePage'
import AppLayout from './components/layout/AppLayout'
import { fetchBooks, fetchBookById, invalidateBooks } from './store/slices/bookSlice'
import { fetchPublicCategories } from './store/slices/categorySlice'
import { addToCart, fetchCart, syncGuestCart, clearCartState, invalidateCart } from './store/slices/cartSlice'
import { fetchWishlist, syncGuestWishlist, clearWishlistState } from './store/slices/wishlistSlice'
import bookService from './services/bookService'
import {
  applyRealtimeRead,
  applyRealtimeReadAll,
  clearNotificationsState,
  fetchUnreadCount,
  receiveRealtimeNotification,
} from './store/slices/notificationSlice'
import { acquireNotificationSocket, NOTIFICATION_EVENTS } from './services/notificationSocket'
import { parseRouteFromSearch, sanitizeRoute, syncBrowserUrl, isPaymentReturnUrl, canUseShoppingFeatures } from './utils/navigationHistory'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const MAX_INT32 = 2147483647
const DEFAULT_BOOK_FILTERS = { search: '', categoryId: '', minPrice: '', maxPrice: '', sort: 'newest' }
const SEMANTIC_TOP_K = 5
const resetToken = new URLSearchParams(window.location.hash.slice(1)).get('resetToken') || ''
if (resetToken) window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`)
const hasInitialPaymentReturn = typeof window !== 'undefined' && isPaymentReturnUrl(window.location.pathname, window.location.search)

function buildSemanticSearchPayload(query, filters) {
  const normalizedQuery = typeof query === 'string' ? query.trim() : ''
  if (!normalizedQuery) {
    return { error: 'Nhập câu hỏi bạn muốn tìm kiếm.' }
  }
  if (normalizedQuery.length > 2000) {
    return { error: 'Câu hỏi tìm kiếm không được vượt quá 2.000 ký tự.' }
  }

  const payload = { query: normalizedQuery, topK: SEMANTIC_TOP_K }
  const rawCategoryId = filters.categoryId
  if (rawCategoryId !== '' && rawCategoryId !== null && rawCategoryId !== undefined) {
    const categoryId = Number(rawCategoryId)
    if (!Number.isInteger(categoryId) || categoryId < 1 || categoryId > MAX_INT32) {
      return { error: 'Thể loại được chọn không hợp lệ.' }
    }
    payload.categoryId = categoryId
  }

  const rawMinPrice = filters.minPrice
  const rawMaxPrice = filters.maxPrice
  const hasMinPrice = rawMinPrice !== '' && rawMinPrice !== null && rawMinPrice !== undefined
  const hasMaxPrice = rawMaxPrice !== '' && rawMaxPrice !== null && rawMaxPrice !== undefined
  const minPrice = hasMinPrice ? Number(rawMinPrice) : null
  const maxPrice = hasMaxPrice ? Number(rawMaxPrice) : null

  if (
    (hasMinPrice && (!Number.isInteger(minPrice) || minPrice < 0 || minPrice > MAX_INT32)) ||
    (hasMaxPrice && (!Number.isInteger(maxPrice) || maxPrice < 0 || maxPrice > MAX_INT32))
  ) {
    return { error: 'Giá lọc phải là số nguyên không âm hợp lệ.' }
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return { error: 'Giá tối thiểu không được lớn hơn giá tối đa.' }
  }

  if (hasMinPrice) payload.minPrice = minPrice
  if (hasMaxPrice) payload.maxPrice = maxPrice
  return { payload }
}

function getSemanticSearchErrorMessage(error) {
  if (error?.code === 'INVALID_SEMANTIC_RESPONSE') {
    return 'Dịch vụ tìm kiếm trả về kết quả không hợp lệ. Vui lòng thử lại.'
  }
  const status = error?.status || error?.response?.status
  if (status === 429) {
    return 'Bạn tìm kiếm quá nhanh. Vui lòng chờ một lát rồi thử lại.'
  }
  if (status === 502 || status === 503) {
    return 'Dịch vụ tìm kiếm ngữ nghĩa hiện không khả dụng. Vui lòng thử lại sau.'
  }
  if (status === 504) {
    return 'Yêu cầu tìm kiếm mất quá nhiều thời gian. Vui lòng thử lại.'
  }
  if (status === 400) {
    return 'Không thể tìm kiếm với thông tin đã nhập. Hãy kiểm tra câu hỏi và bộ lọc.'
  }
  if (!status) {
    return 'Không thể kết nối dịch vụ tìm kiếm. Vui lòng kiểm tra kết nối và thử lại.'
  }
  return 'Không thể hoàn tất tìm kiếm ngữ nghĩa. Vui lòng thử lại.'
}

function createEmptyAuthForm(token = '') {
  return {
    fullName: '',
    email: '',
    phone: '',
    address: '',
    password: '',
    confirmPassword: '',
    currentPassword: '',
    newPassword: '',
    token,
    otp: '',
  }
}

/* 400 trả về từ validateMiddleware có errors[{field, message}]; gộp theo field
 * vì một trường có thể trượt nhiều luật (mật khẩu thiếu chữ hoa lẫn chữ số). */
function extractFieldErrors(requestError) {
  const list = requestError?.data?.errors
  if (!Array.isArray(list)) return {}
  return list.reduce((acc, { field, message } = {}) => {
    if (!field || !message) return acc
    acc[field] = [...(acc[field] || []), message]
    return acc
  }, {})
}

/* Message ngoài <label> để không lẫn vào tên của ô nhập khi đọc bằng screen reader. */
function AuthField({ label, errors, hint, children }) {
  return (
    <div className={errors ? 'auth-field invalid' : 'auth-field'}>
      <label>{label}{children}</label>
      {(errors || []).map((msg) => <p key={msg} className="field-error" role="alert">{msg}</p>)}
      {!errors && hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  )
}

function formatCountdown(seconds) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`
}

function readStoredUser() {
  try {
    if (!localStorage.getItem('accessToken') && !sessionStorage.getItem('accessToken')) return null
    return JSON.parse(localStorage.getItem('user') || 'null')
  } catch {
    return null
  }
}

function hasAdminRole(userObj) {
  return Boolean(userObj && userObj.role === 'Admin')
}

function isUserShipper(userObj) {
  return Boolean(userObj && userObj.role === 'Shipper')
}

function isUserCustomer(userObj) {
  return Boolean(userObj && userObj.role === 'Customer')
}

function isUserManager(userObj) {
  return Boolean(userObj && userObj.role === 'Manager')
}

function isUserEmployee(userObj) {
  return Boolean(userObj && userObj.role === 'Employee')
}

function getInitialRoute(storedUser) {
  if (hasInitialPaymentReturn) {
    return { tab: 'books', bookId: null, adminTab: 'overview' }
  }
  const parsed = parseRouteFromSearch(window.location.search)
  if (resetToken && !new URLSearchParams(window.location.search).get('tab')) {
    parsed.tab = 'account'
  }
  return sanitizeRoute(parsed, {
    hasAdminRole: hasAdminRole(storedUser),
    isCustomer: isUserCustomer(storedUser),
    isShipper: isUserShipper(storedUser),
    isManager: isUserManager(storedUser),
    isEmployee: isUserEmployee(storedUser),
    hasUser: Boolean(storedUser),
    hasCheckoutItems: false,
  })
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  const accessToken = sessionStorage.getItem('accessToken') || localStorage.getItem('accessToken')
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  const response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' })
  const data = response.status === 204 ? null : await response.json()
  if (!response.ok) {
    const error = new Error(data?.message || 'Đã xảy ra lỗi.')
    error.data = data
    throw error
  }
  return data
}

function App() {
  const dispatch = useDispatch()
  const {
    books,
    total,
    totalPages,
    priceRange,
    selectedBook,
    booksQueryKey,
    booksNeedsReload,
    selectedBookAttemptedId,
    selectedBookNeedsReload,
    clientBooksLoading: booksLoading,
    clientBooksError: bookError,
    bookDetailLoading,
    bookDetailError,
  } = useSelector((state) => state.books)
  const { publicCategories, publicFetchStatus } = useSelector((state) => state.categories)

  const [user, setUser] = useState(() => readStoredUser())
  const [initialRoute] = useState(() => getInitialRoute(readStoredUser()))
  const [activeTab, setActiveTab] = useState(initialRoute.tab)
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState(DEFAULT_BOOK_FILTERS)
  const [queryFilters, setQueryFilters] = useState(DEFAULT_BOOK_FILTERS)
  const [searchMode, setSearchMode] = useState('keyword')
  const [semanticQuery, setSemanticQuery] = useState('')
  const [semanticBooks, setSemanticBooks] = useState([])
  const [semanticTotal, setSemanticTotal] = useState(0)
  const [semanticLoading, setSemanticLoading] = useState(false)
  const [semanticError, setSemanticError] = useState('')
  const [semanticHasSearched, setSemanticHasSearched] = useState(false)
  const semanticRequestIdRef = useRef(0)
  const semanticAbortControllerRef = useRef(null)
  const [selectedBookId, setSelectedBookId] = useState(initialRoute.bookId)
  const [adminTab, setAdminTab] = useState(initialRoute.adminTab)
  const [bookViewOptions, setBookViewOptions] = useState(null)
  const [checkoutData, setCheckoutData] = useState({ items: [], total: 0 })
  const [guestCartVersion, setGuestCartVersion] = useState(0)
  const [isPaymentReturn, setIsPaymentReturn] = useState(hasInitialPaymentReturn)
  const completedCheckoutRef = useRef(false)
  const cartState = useSelector((state) => state.cart)
  const wishlistState = useSelector((state) => state.wishlist)
  const hasAdminRoleAccess = hasAdminRole(user)
  const isShipper = isUserShipper(user)
  const isManager = isUserManager(user)
  const isEmployee = isUserEmployee(user)
  // KAN-203 Phase 3: quyền mua sắm (giỏ hàng / yêu thích / đơn mua / checkout) — helper dùng chung
  const canShop = canUseShoppingFeatures(user)

  const [mode, setMode] = useState(resetToken ? 'reset' : 'login')
  const [form, setForm] = useState(() => createEmptyAuthForm(resetToken))
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [resendingOtp, setResendingOtp] = useState(false)
  const [verificationEmail, setVerificationEmail] = useState('')
  const [verificationExpiresAt, setVerificationExpiresAt] = useState(null)
  const [verificationLockedUntil, setVerificationLockedUntil] = useState(null)
  const [clockNow, setClockNow] = useState(0)
  const otpSecondsRemaining = verificationExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(verificationExpiresAt) - clockNow) / 1000))
    : 0
  const otpLockSecondsRemaining = verificationLockedUntil
    ? Math.max(0, Math.ceil((Date.parse(verificationLockedUntil) - clockNow) / 1000))
    : 0

  useEffect(() => {
    if (mode !== 'verify') return undefined
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [mode])

  useEffect(() => {
    const handleGuestCartUpdated = () => setGuestCartVersion((version) => version + 1)
    window.addEventListener('sern:guest-cart-updated', handleGuestCartUpdated)
    return () => window.removeEventListener('sern:guest-cart-updated', handleGuestCartUpdated)
  }, [])

  const applyRouteState = useCallback((route, viewOptions = null) => {
    setActiveTab(route.tab)
    setSelectedBookId(route.bookId)
    setAdminTab(route.adminTab)
    setBookViewOptions(viewOptions)
  }, [])

  const clearAuthenticatedSession = useCallback(() => {
    localStorage.removeItem('accessToken')
    sessionStorage.removeItem('accessToken')
    localStorage.removeItem('user')
    setUser(null)
    setCheckoutData({ items: [], total: 0 })
    completedCheckoutRef.current = false
    setForm(createEmptyAuthForm())
    dispatch(clearCartState())
    dispatch(clearWishlistState())
    dispatch(clearNotificationsState())
  }, [dispatch])

  const navigateTo = useCallback((nextRoute, options = {}) => {
    const {
      replace = false,
      viewOptions = null,
      allowCheckout = false,
    } = options
    const leavingCompletedCheckout = activeTab === 'checkout' && completedCheckoutRef.current && nextRoute?.tab !== 'checkout'
    if (leavingCompletedCheckout) {
      completedCheckoutRef.current = false
      setCheckoutData({ items: [], total: 0 })
    }
    const leavingPaymentReturn = isPaymentReturn
    if (leavingPaymentReturn) {
      setIsPaymentReturn(false)
    }
    const liveUser = readStoredUser()
    if (!liveUser && user) {
      clearAuthenticatedSession()
    }
    const effectiveUser = liveUser || null
    const authorized = sanitizeRoute(nextRoute, {
      hasAdminRole: hasAdminRole(effectiveUser),
      isCustomer: isUserCustomer(effectiveUser),
      isShipper: isUserShipper(effectiveUser),
      isManager: isUserManager(effectiveUser),
      isEmployee: isUserEmployee(effectiveUser),
      hasUser: Boolean(effectiveUser),
      hasCheckoutItems: allowCheckout || checkoutData.items.length > 0,
    })
    applyRouteState(authorized, viewOptions)
    syncBrowserUrl(authorized, { replace: replace || leavingCompletedCheckout || leavingPaymentReturn })
  }, [activeTab, user, checkoutData.items.length, isPaymentReturn, applyRouteState, clearAuthenticatedSession])

  const handleSelectBook = useCallback((id, options = null) => {
    navigateTo({ tab: 'books', bookId: Number(id) }, { viewOptions: options })
  }, [navigateTo])

  const handleAddBookToCart = useCallback(async (book, quantity) => {
    if (!book || !quantity) return
    if (user) {
      await dispatch(addToCart({ bookId: book.id, quantity })).unwrap()
      return
    }
    const current = JSON.parse(localStorage.getItem('guestCart') || '[]')
    const existing = current.find((item) => (item.bookId || item.id) === book.id)
    const guestPricing = {
      price: book.price,
      discount: book.discount || 0,
      effectiveDiscount: book.effectiveDiscount ?? book.discount ?? 0,
      flashSaleDiscount: book.flash_sale_discount,
      flashSaleActive: Boolean(book.flashSaleActive),
      flashSaleEndsAt: book.flash_sale_ends_at,
      unitPrice: book.effectivePrice ?? book.price,
    }
    if (existing) {
      existing.quantity = Math.min(Number(book.quantity) || existing.quantity + quantity, existing.quantity + quantity)
      Object.assign(existing, guestPricing)
    } else {
      current.unshift({ id: book.id, bookId: book.id, title: book.title, author: book.author, ...guestPricing, quantity, stock: book.quantity, image: book.image })
    }
    localStorage.setItem('guestCart', JSON.stringify(current))
    window.dispatchEvent(new CustomEvent('sern:guest-cart-updated'))
  }, [dispatch, user])

  const handleBuyNow = useCallback(async (book, quantity) => {
    if (!book || !quantity) return
    await handleAddBookToCart(book, quantity)
    navigateTo({ tab: 'cart' })
  }, [handleAddBookToCart, navigateTo])

  const update = (event) => {
    const { name } = event.target
    const value = name === 'otp'
      ? event.target.value.replace(/\D/g, '').slice(0, 6)
      : event.target.value
    setForm((current) => ({ ...current, [name]: value }))
    setFieldErrors((current) => {
      if (!current[name]) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }
  const changeMode = (nextMode) => {
    setMode(nextMode)
    setMessage('')
    setError('')
    setFieldErrors({})
    if (nextMode !== 'verify') {
      setForm((current) => ({ ...current, otp: '' }))
    }
  }

  function applyOtpErrorState(requestError) {
    if (requestError.data?.expiresAt) setVerificationExpiresAt(requestError.data.expiresAt)
    if (requestError.data?.lockedUntil) setVerificationLockedUntil(requestError.data.lockedUntil)
    if (requestError.data?.otpExpired) setVerificationExpiresAt(new Date(0).toISOString())
  }

  const debouncedApplyFilters = useMemo(
    () => debounce((nextFilters) => {
      setQueryFilters(nextFilters)
      setPage(1)
    }, 350),
    []
  )

  useEffect(() => {
    return () => {
      debouncedApplyFilters.cancel()
    }
  }, [debouncedApplyFilters])

  const invalidateSemanticRequest = useCallback(() => {
    semanticRequestIdRef.current += 1
    semanticAbortControllerRef.current?.abort()
    semanticAbortControllerRef.current = null
    setSemanticLoading(false)
  }, [])

  const clearSemanticSearch = useCallback(() => {
    invalidateSemanticRequest()
    setSemanticBooks([])
    setSemanticTotal(0)
    setSemanticError('')
    setSemanticHasSearched(false)
  }, [invalidateSemanticRequest])

  const handleFilterChange = useCallback((nextFilters, { immediate = false } = {}) => {
    setFilters(nextFilters)
    if (immediate) {
      debouncedApplyFilters.cancel()
      setQueryFilters(nextFilters)
      setPage(1)
      return
    }
    debouncedApplyFilters(nextFilters)
  }, [debouncedApplyFilters])

  const handleBrowseBooks = useCallback(({ categoryId = '', sort = 'newest' } = {}) => {
    handleFilterChange({ ...DEFAULT_BOOK_FILTERS, categoryId, sort }, { immediate: true })
    navigateTo({ tab: 'books', bookId: null })
  }, [handleFilterChange, navigateTo])

  const handleResetFilters = useCallback(() => {
    debouncedApplyFilters.cancel()
    setFilters({ ...DEFAULT_BOOK_FILTERS })
    setQueryFilters({ ...DEFAULT_BOOK_FILTERS })
    setPage(1)
    if (searchMode === 'semantic') clearSemanticSearch()
  }, [clearSemanticSearch, debouncedApplyFilters, searchMode])

  const handleSemanticQueryChange = useCallback((value) => {
    setSemanticQuery(value)
    clearSemanticSearch()
  }, [clearSemanticSearch])

  const handleSemanticSearch = useCallback(async () => {
    invalidateSemanticRequest()
    const requestId = semanticRequestIdRef.current
    const { payload, error: validationError } = buildSemanticSearchPayload(semanticQuery, filters)
    setSemanticBooks([])
    setSemanticTotal(0)
    setSemanticHasSearched(true)
    setSemanticError('')
    if (validationError) {
      setSemanticError(validationError)
      return
    }

    const controller = new AbortController()
    semanticAbortControllerRef.current = controller
    setSemanticLoading(true)
    try {
      const response = await bookService.semanticSearch(payload, { signal: controller.signal })
      if (requestId !== semanticRequestIdRef.current) return
      if (
        !response ||
        !Array.isArray(response.books) ||
        response.books.some((book) =>
          !book ||
          typeof book !== 'object' ||
          Array.isArray(book) ||
          !Number.isInteger(book.id) ||
          book.id <= 0 ||
          typeof book.title !== 'string' ||
          !(book.author === null || typeof book.author === 'string') ||
          typeof book.price !== 'number' ||
          !Number.isFinite(book.price)
        )
      ) {
        throw Object.assign(new Error(), { code: 'INVALID_SEMANTIC_RESPONSE' })
      }
      setSemanticBooks(response.books)
      setSemanticTotal(Number.isFinite(response.total) ? response.total : response.books.length)
    } catch (requestError) {
      if (
        controller.signal.aborted ||
        requestError?.code === 'ERR_CANCELED' ||
        requestId !== semanticRequestIdRef.current
      ) {
        return
      }
      setSemanticBooks([])
      setSemanticTotal(0)
      setSemanticError(getSemanticSearchErrorMessage(requestError))
    } finally {
      if (requestId === semanticRequestIdRef.current) {
        setSemanticLoading(false)
        semanticAbortControllerRef.current = null
      }
    }
  }, [filters, invalidateSemanticRequest, semanticQuery])

  const handleSearchModeChange = useCallback((nextMode) => {
    if (nextMode !== 'keyword' && nextMode !== 'semantic') return
    if (nextMode === searchMode) return
    clearSemanticSearch()
    setSearchMode(nextMode)
  }, [clearSemanticSearch, searchMode])

  const handleBookFilterChange = useCallback((nextFilters, options) => {
    handleFilterChange(nextFilters, options)
    if (searchMode === 'semantic') clearSemanticSearch()
  }, [clearSemanticSearch, handleFilterChange, searchMode])

  const loadBooks = useCallback(() => {
    if (activeTab !== 'books' || selectedBookId || searchMode !== 'keyword') return
    const trimmedSearch = typeof queryFilters.search === 'string' ? queryFilters.search.trim() : ''
    const hasMin = queryFilters.minPrice !== '' && queryFilters.minPrice !== null && queryFilters.minPrice !== undefined
    const hasMax = queryFilters.maxPrice !== '' && queryFilters.maxPrice !== null && queryFilters.maxPrice !== undefined
    const minVal = hasMin ? Number(queryFilters.minPrice) : null
    const maxVal = hasMax ? Number(queryFilters.maxPrice) : null
    if (
      (hasMin && (!Number.isInteger(minVal) || minVal < 0 || minVal > MAX_INT32)) ||
      (hasMax && (!Number.isInteger(maxVal) || maxVal < 0 || maxVal > MAX_INT32)) ||
      (minVal !== null && maxVal !== null && minVal > maxVal)
    ) {
      return
    }
    const query = {
      page,
      limit: 8,
      ...(trimmedSearch ? { search: trimmedSearch } : {}),
      ...(queryFilters.categoryId ? { categoryId: queryFilters.categoryId } : {}),
      ...(hasMin ? { minPrice: minVal } : {}),
      ...(hasMax ? { maxPrice: maxVal } : {}),
      ...(queryFilters.sort ? { sort: queryFilters.sort } : {}),
    }
    const queryKey = JSON.stringify(query)
    if (!booksNeedsReload && booksQueryKey === queryKey) {
      return
    }
    dispatch(fetchBooks(query))
  }, [activeTab, page, queryFilters, selectedBookId, booksQueryKey, booksNeedsReload, dispatch, searchMode])

  useEffect(() => {
    loadBooks()
  }, [loadBooks])

  useEffect(() => {
    if (activeTab !== 'books') return undefined
    const refreshFlashSalePrices = () => {
      if (document.visibilityState !== 'visible') return
      if (selectedBookId) {
        dispatch(fetchBookById(selectedBookId))
        return
      }
      if (searchMode !== 'keyword') return
      const query = booksQueryKey ? JSON.parse(booksQueryKey) : null
      if (query) dispatch(fetchBooks(query))
    }
    const interval = window.setInterval(refreshFlashSalePrices, 15000)
    document.addEventListener('visibilitychange', refreshFlashSalePrices)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshFlashSalePrices)
    }
  }, [activeTab, selectedBookId, booksQueryKey, dispatch, searchMode])

  useEffect(() => () => {
    semanticRequestIdRef.current += 1
    semanticAbortControllerRef.current?.abort()
  }, [])

  useEffect(() => {
    if ((activeTab === 'books' && !selectedBookId) || activeTab === 'home') {
      if (publicFetchStatus === 'idle') dispatch(fetchPublicCategories())
    }
  }, [activeTab, selectedBookId, publicFetchStatus, dispatch])

  useEffect(() => {
    if (!selectedBookId) return
    if (!selectedBookNeedsReload && Number(selectedBookAttemptedId) === Number(selectedBookId)) {
      return
    }
    dispatch(fetchBookById(selectedBookId))
  }, [selectedBookId, selectedBookAttemptedId, selectedBookNeedsReload, dispatch])

  useEffect(() => {
    const handlePopState = () => {
      if (isPaymentReturnUrl(window.location.pathname, window.location.search)) {
        setIsPaymentReturn(true)
        return
      }
      if (isPaymentReturn) {
        setIsPaymentReturn(false)
      }
      const hadCompletedCheckout = completedCheckoutRef.current
      if (hadCompletedCheckout) {
        completedCheckoutRef.current = false
        setCheckoutData({ items: [], total: 0 })
      }
      const liveUser = readStoredUser()
      if (!liveUser && user) {
        clearAuthenticatedSession()
      } else if (liveUser && liveUser.id !== user?.id) {
        setUser(liveUser)
      }
      const parsed = parseRouteFromSearch(window.location.search)
      const authorized = sanitizeRoute(parsed, {
        hasAdminRole: hasAdminRole(liveUser),
        isCustomer: isUserCustomer(liveUser),
        isShipper: isUserShipper(liveUser),
        isManager: isUserManager(liveUser),
        isEmployee: isUserEmployee(liveUser),
        hasUser: Boolean(liveUser),
        hasCheckoutItems: hadCompletedCheckout ? false : checkoutData.items.length > 0,
      })
      applyRouteState(authorized)
      if (
        authorized.tab !== parsed.tab ||
        authorized.bookId !== parsed.bookId ||
        authorized.adminTab !== parsed.adminTab
      ) {
        syncBrowserUrl(authorized, { replace: true })
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [isPaymentReturn, user, checkoutData.items.length, applyRouteState, clearAuthenticatedSession])

  useEffect(() => {
    const handleStorageSync = (event) => {
      if (event.key !== null && event.key !== 'accessToken' && event.key !== 'user') return
      if (event.key === 'accessToken') {
        if (event.newValue) {
          sessionStorage.setItem('accessToken', event.newValue)
        } else {
          sessionStorage.removeItem('accessToken')
        }
      }
      const liveUser = readStoredUser()
      if (!liveUser || liveUser.id !== user?.id) {
        if (!liveUser) {
          clearAuthenticatedSession()
        } else {
          setUser(liveUser)
          setCheckoutData({ items: [], total: 0 })
          completedCheckoutRef.current = false
          if (canUseShoppingFeatures(liveUser)) {
            dispatch(fetchCart())
            dispatch(fetchWishlist())
          }
        }
        const sanitized = sanitizeRoute({ tab: activeTab, bookId: selectedBookId, adminTab }, {
          hasAdminRole: hasAdminRole(liveUser),
          isCustomer: isUserCustomer(liveUser),
          isShipper: isUserShipper(liveUser),
          isManager: isUserManager(liveUser),
          isEmployee: isUserEmployee(liveUser),
          hasUser: Boolean(liveUser),
          hasCheckoutItems: false,
        })
        applyRouteState(sanitized)
        if (!isPaymentReturnUrl(window.location.pathname, window.location.search)) {
          syncBrowserUrl(sanitized, { replace: true })
        }
        if (!liveUser) setMode('login')
      }
    }

    window.addEventListener('storage', handleStorageSync)
    return () => {
      window.removeEventListener('storage', handleStorageSync)
    }
  }, [activeTab, selectedBookId, adminTab, user, dispatch, applyRouteState, clearAuthenticatedSession])

  useEffect(() => {
    if (!(localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken'))) return
    // KAN-203 Phase 3: 4 role nội bộ không tải giỏ hàng / wishlist thừa
    if (!canUseShoppingFeatures(readStoredUser())) return
    dispatch(fetchCart())
    dispatch(fetchWishlist())
  }, [dispatch])

  useEffect(() => {
    if (!['Customer', 'Employee', 'Manager', 'Admin'].includes(user?.role)) return undefined

    dispatch(fetchUnreadCount())

    let lease = null
    try {
      lease = acquireNotificationSocket()
    } catch {
      return undefined
    }

    const { socket } = lease
    const handleNew = (payload) => dispatch(receiveRealtimeNotification(payload))
    const handleRead = (payload) => dispatch(applyRealtimeRead(payload))
    const handleReadAll = (payload) => dispatch(applyRealtimeReadAll(payload))

    socket.on(NOTIFICATION_EVENTS.new, handleNew)
    socket.on(NOTIFICATION_EVENTS.read, handleRead)
    socket.on(NOTIFICATION_EVENTS.readAll, handleReadAll)

    return () => {
      socket.off(NOTIFICATION_EVENTS.new, handleNew)
      socket.off(NOTIFICATION_EVENTS.read, handleRead)
      socket.off(NOTIFICATION_EVENTS.readAll, handleReadAll)
      lease.release()
    }
  }, [user?.id, user?.role, dispatch])

  const forceToLoginWithError = useCallback((errorMsg) => {
    clearAuthenticatedSession()
    const nextRoute = { tab: 'account', bookId: null, adminTab: 'overview' }
    applyRouteState(nextRoute)
    syncBrowserUrl(nextRoute, { replace: true })
    setMode('login')
    setError(errorMsg)
  }, [applyRouteState, clearAuthenticatedSession])

  useEffect(() => {
    const handleAccountBlocked = (event) => {
      const blockMsg = event?.detail?.message || 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.'
      forceToLoginWithError(blockMsg)
    }

    const handleSessionExpired = (event) => {
      const expiredMsg = event?.detail?.message || 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.'
      forceToLoginWithError(expiredMsg)
    }

    const handleSessionRefreshed = (event) => {
      if (event?.detail?.user) {
        setUser(event.detail.user)
      }
    }

    window.addEventListener('sern:account-blocked', handleAccountBlocked)
    window.addEventListener('sern:session-expired', handleSessionExpired)
    window.addEventListener('sern:session-refreshed', handleSessionRefreshed)
    return () => {
      window.removeEventListener('sern:account-blocked', handleAccountBlocked)
      window.removeEventListener('sern:session-expired', handleSessionExpired)
      window.removeEventListener('sern:session-refreshed', handleSessionRefreshed)
    }
  }, [forceToLoginWithError])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setFieldErrors({})
    setLoading(true)
    try {
      const path = mode === 'register' ? '/auth/register'
        : mode === 'forgot' ? '/auth/forgot-password'
          : mode === 'reset' ? '/auth/reset-password'
            : mode === 'change' ? '/auth/change-password'
              : mode === 'verify' ? '/auth/verify-email' : '/auth/login'
      const payload = mode === 'register'
        ? { fullName: form.fullName, email: form.email, phone: form.phone, address: form.address, password: form.password, confirmPassword: form.confirmPassword }
        : mode === 'verify'
          ? { email: verificationEmail || form.email, otp: form.otp }
        : mode === 'forgot'
          ? { email: form.email }
          : mode === 'reset'
            ? { token: form.token, password: form.password, confirmPassword: form.confirmPassword }
            : mode === 'change'
              ? { currentPassword: form.currentPassword, newPassword: form.newPassword, confirmPassword: form.confirmPassword }
              : { email: form.email, password: form.password }
      const data = await request(path, { method: 'POST', body: JSON.stringify(payload) })
      if (mode === 'forgot') {
        setMessage(data.message)
      } else if (mode === 'reset' || mode === 'change') {
        sessionStorage.removeItem('accessToken')
        localStorage.removeItem('accessToken')
        localStorage.removeItem('user')
        setUser(null)
        setMode('login')
        setForm({ ...form, password: '', confirmPassword: '', currentPassword: '', newPassword: '', token: '' })
        if (mode === 'reset') syncBrowserUrl({ tab: 'account', bookId: null, adminTab: 'overview' }, { replace: true })
        setMessage(data.message)
      } else if (mode === 'register') {
        setVerificationEmail(data.email || form.email.trim())
        setVerificationExpiresAt(data.expiresAt || null)
        setVerificationLockedUntil(null)
        setClockNow(Date.now())
        setForm((current) => ({ ...current, password: '', confirmPassword: '', otp: '' }))
        setMode('verify')
        setMessage(data.message)
      } else if (mode === 'verify') {
        setForm((current) => ({
          ...current,
          email: verificationEmail || current.email,
          password: '',
          confirmPassword: '',
          otp: ''
        }))
        setVerificationExpiresAt(null)
        setVerificationLockedUntil(null)
        setMode('login')
        setMessage(data.message)
      } else {
        setUser(data.user)
        sessionStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('user', JSON.stringify(data.user))
        setForm(createEmptyAuthForm())
        if (canUseShoppingFeatures(data.user)) {
          dispatch(syncGuestCart())
          dispatch(syncGuestWishlist())
        }
        const authenticatedRoute = { tab: 'books', bookId: null, adminTab: 'overview' }
        applyRouteState(authenticatedRoute)
        syncBrowserUrl(authenticatedRoute, { replace: true })
        setMessage('Đăng nhập thành công.')
      }
    } catch (submitError) {
      if (mode === 'register' && submitError.data?.accountCreated) {
        setVerificationEmail(submitError.data.email || form.email.trim())
        setVerificationExpiresAt(submitError.data.otpExpired
          ? new Date(0).toISOString()
          : submitError.data.expiresAt || null)
        setClockNow(Date.now())
        setForm((current) => ({ ...current, password: '', confirmPassword: '', otp: '' }))
        setMode('verify')
        setError(submitError.message)
      } else if (mode === 'login' && submitError.data?.code === 'EMAIL_NOT_VERIFIED') {
        setVerificationEmail(form.email.trim())
        setVerificationExpiresAt(submitError.data.expiresAt || null)
        setVerificationLockedUntil(submitError.data.lockedUntil || null)
        setClockNow(Date.now())
        setForm((current) => ({ ...current, password: '', otp: '' }))
        setMode('verify')
        setMessage(submitError.message)
      } else {
        if (mode === 'verify') applyOtpErrorState(submitError)
        const fields = extractFieldErrors(submitError)
        setFieldErrors(fields)
        if (!Object.keys(fields).length) setError(submitError.message)
      }
    } finally {
      setLoading(false)
    }
  }

  async function resendEmailOtp() {
    if (loading || resendingOtp || otpSecondsRemaining > 0) return
    setError('')
    setMessage('')
    setResendingOtp(true)
    try {
      const data = await request('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email: verificationEmail || form.email }),
      })
      if (data.expiresAt) setVerificationExpiresAt(data.expiresAt)
      setMessage(data.message)
    } catch (resendError) {
      applyOtpErrorState(resendError)
      setError(resendError.message)
    } finally {
      setResendingOtp(false)
    }
  }

  function logout() {
    request('/auth/logout', { method: 'POST' }).catch(() => {})
    clearAuthenticatedSession()
    const nextRoute = { tab: 'home', bookId: null, adminTab: 'overview' }
    applyRouteState(nextRoute)
    syncBrowserUrl(nextRoute, { replace: false })
    setMessage('Bạn đã đăng xuất.')
  }

  const handleProfileUpdated = useCallback((updated) => {
    setUser(updated)
  }, [])

  const guestCartCount = (() => {
    void guestCartVersion
    try {
      const g = JSON.parse(localStorage.getItem('guestCart') || '[]')
      return Array.isArray(g) ? g.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0) : 0
    } catch {
      return 0
    }
  })()

  const guestWishlistCount = (() => {
    try {
      const g = JSON.parse(localStorage.getItem('guestWishlist') || '[]')
      return Array.isArray(g) ? g.length : 0
    } catch {
      return 0
    }
  })()

  const cartBadgeCount = user ? (cartState.totalQuantity || cartState.items.length) : guestCartCount
  const wishlistBadgeCount = user ? (wishlistState.totalItems || wishlistState.items.length) : guestWishlistCount

  return (
    <AppLayout
      activeTab={activeTab}
      navigateTo={navigateTo}
      cartBadgeCount={cartBadgeCount}
      wishlistBadgeCount={wishlistBadgeCount}
      user={user}
      hasAdminRole={hasAdminRoleAccess}
      isShipper={isShipper}
      isManager={isManager}
      isEmployee={isEmployee}
      onQuickSearch={(query) => {
        handleSearchModeChange('keyword')
        handleFilterChange({ ...filters, search: query }, { immediate: true })
        navigateTo({ tab: 'books', bookId: null })
      }}
    >

      {isPaymentReturn ? (
        <PaymentResult 
          searchString={window.location.search}
          onViewOrders={() => {
            dispatch(invalidateCart())
            dispatch(invalidateBooks())
            navigateTo({ tab: 'orders' }, { replace: true })
          }}
          onContinueShopping={() => {
            dispatch(invalidateCart())
            dispatch(invalidateBooks())
            navigateTo({ tab: 'books', bookId: null }, { replace: true })
          }}
          onGoToCart={() => {
            dispatch(fetchCart())
            navigateTo({ tab: 'cart' }, { replace: true })
          }}
        />
      ) : activeTab === 'admin' && (hasAdminRoleAccess || isManager || isEmployee) ? (
        <AdminDashboard
          userRole={user?.role}
          activeAdminTab={adminTab}
          onAdminTabChange={(nextAdminTab) => navigateTo({ tab: 'admin', adminTab: nextAdminTab })}
        />
      ) : activeTab === 'shipper' && isShipper ? (
        <ShipperAssignments />
      ) : activeTab === 'chat' && (
        isUserCustomer(user) || isUserEmployee(user) || isUserManager(user) || hasAdminRole(user)
      ) ? (
        <ChatWorkspace currentUser={user} />
      ) : activeTab === 'community' ? (
        <CommunityPage user={user} navigateTo={navigateTo} />
      ) : activeTab === 'checkout' && canShop ? (
        <CheckoutPage 
          checkoutItems={checkoutData.items}
          currentUser={user}
          onBackToCart={() => navigateTo({ tab: 'cart' })}
          onContinueShopping={() => navigateTo({ tab: 'books', bookId: null })}
          onViewOrders={() => navigateTo({ tab: 'orders' })}
          onOrderCompleted={() => {
            completedCheckoutRef.current = true
            dispatch(invalidateBooks())
            if (localStorage.getItem('accessToken')) {
              dispatch(fetchCart())
            }
          }}
        />
      ) : activeTab === 'orders' && canShop && isUserCustomer(user) ? (
        <OrderHistoryPage
          onContinueShopping={() => navigateTo({ tab: 'books', bookId: null })}
          onGoToCart={() => navigateTo({ tab: 'cart' })}
          onSelectBook={handleSelectBook}
        />
      ) : activeTab === 'cart' && canShop ? (
        <CartPage
          onContinueShopping={() => navigateTo({ tab: 'books', bookId: null })}
          onCheckout={(items, total) => {
            completedCheckoutRef.current = false
            setCheckoutData({ items, total })
            navigateTo({ tab: 'checkout' }, { allowCheckout: items.length > 0 })
          }}
        />
      ) : activeTab === 'wishlist' && canShop ? (
        <WishlistPage
          onContinueShopping={() => navigateTo({ tab: 'books', bookId: null })}
          onSelectBook={handleSelectBook}
        />
      ) : activeTab === 'home' ? (
        <HomePage
          onSelectBook={handleSelectBook}
          onBrowseBooks={handleBrowseBooks}
          onNavigate={navigateTo}
          publicCategories={publicCategories}
          canShop={canShop}
        />
      ) : activeTab === 'books' ? (
        selectedBookId ? (
          selectedBook && Number(selectedBook.id) === Number(selectedBookId) ? (
            <BookDetail
              book={selectedBook}
              canShop={canShop}
              onBack={() => navigateTo({ tab: 'books', bookId: null })}
              onSelectBook={handleSelectBook}
              onAddToCart={handleAddBookToCart}
              onBuyNow={handleBuyNow}
              currentUser={user}
              onRequireLogin={() => { navigateTo({ tab: 'account' }); setMode('login'); }}
              initialReviewTab={bookViewOptions?.tab}
              scrollToReviews={Boolean(bookViewOptions?.scrollToReviews || bookViewOptions?.scrollToDiscussions || bookViewOptions?.scrollToOwnReview)}
              scrollToOwnReview={Boolean(bookViewOptions?.scrollToOwnReview)}
            />
          ) : (
            <div className="books-page">
              <div className="empty-state">
                {bookDetailLoading ? (
                  <>
                    <h3>Đang tải chi tiết sách...</h3>
                    <p>Vui lòng chờ trong giây lát.</p>
                  </>
                ) : (
                  <>
                    <h3>Không tìm thấy thông tin sách</h3>
                    <p>{bookDetailError || 'Ấn phẩm không tồn tại hoặc đã ngừng phát hành.'}</p>
                    <button
                      type="button"
                      className="btn-reset"
                      style={{ marginTop: 16 }}
                      onClick={() => navigateTo({ tab: 'books', bookId: null })}
                    >
                      Quay lại cửa hàng sách
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        ) : (
          <BookList 
            books={searchMode === 'semantic' ? semanticBooks : books}
            canShop={canShop}
            total={searchMode === 'semantic' ? semanticTotal : total}
            page={searchMode === 'semantic' ? 1 : page}
            totalPages={searchMode === 'semantic' ? 1 : totalPages}
            categories={publicCategories}
            priceRange={priceRange}
            filters={filters}
            error={searchMode === 'semantic' ? semanticError : bookError}
            loading={searchMode === 'semantic' ? semanticLoading : booksLoading}
            searchMode={searchMode}
            semanticQuery={semanticQuery}
            semanticHasSearched={semanticHasSearched}
            onSearchModeChange={handleSearchModeChange}
            onSemanticQueryChange={handleSemanticQueryChange}
            onSemanticSearch={handleSemanticSearch}
            onFilterChange={handleBookFilterChange}
            onPageChange={(nextPage) => setPage(nextPage)}
            onResetFilters={handleResetFilters}
            onRetry={searchMode === 'semantic' ? handleSemanticSearch : () => dispatch(invalidateBooks())}
            onSelectBook={handleSelectBook}
          />
        )
      ) : user ? (
        <UserProfile 
          user={user} 
          onLogout={logout} 
          onProfileUpdated={handleProfileUpdated}
        />
      ) : (
        <main className="page">
          <section className="intro">
            <span className="eyebrow">SERN BOOKSTORE</span>
            <h1>Mở cánh cửa<br /><em>tri thức.</em></h1>
            <p>Hệ thống bán sách trực tuyến sử dụng SQL Server, Express, React và Node.js.</p>
          </section>
          <section className="card auth-card">
            {mode !== 'verify' && (
              <div className="tabs">
                <button className={mode === 'login' ? 'active' : ''} onClick={() => changeMode('login')}>Đăng nhập</button>
                <button className={mode === 'register' ? 'active' : ''} onClick={() => changeMode('register')}>Đăng ký</button>
              </div>
            )}
            <h2>{mode === 'verify' ? 'Xác minh email' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Quên mật khẩu' : mode === 'reset' ? 'Đặt lại mật khẩu' : 'Chào mừng trở lại'}</h2>
            <p className="muted">
              {mode === 'verify'
                ? `Nhập mã 6 chữ số đã gửi đến ${verificationEmail || form.email}.`
                : mode === 'login'
                  ? 'Đăng nhập để tiếp tục mua sắm.'
                  : 'Nhập thông tin để tiếp tục.'}
            </p>
            <form onSubmit={submit}>
              {mode === 'verify' ? (
                <>
                  <AuthField label="Mã OTP" errors={fieldErrors.otp}>
                    <input
                      name="otp"
                      type="text"
                      value={form.otp}
                      onChange={update}
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength="6"
                      disabled={otpLockSecondsRemaining > 0}
                    />
                  </AuthField>
                  {verificationExpiresAt && (
                    <p className="muted">
                      {otpSecondsRemaining > 0
                        ? `Mã hết hạn sau ${formatCountdown(otpSecondsRemaining)}.`
                        : 'Mã OTP đã hết hạn. Bạn có thể yêu cầu gửi mã mới.'}
                    </p>
                  )}
                  {otpLockSecondsRemaining > 0 && (
                    <p className="error">
                      Có thể thử xác minh lại sau {formatCountdown(otpLockSecondsRemaining)}.
                    </p>
                  )}
                </>
              ) : (
                <>
                  {mode === 'register' && (
                    <AuthField label="Họ và tên" errors={fieldErrors.fullName}>
                      <input name="fullName" value={form.fullName} onChange={update} required minLength="2" />
                    </AuthField>
                  )}
                  {mode === 'register' && (
                    <AuthField label="Số điện thoại" errors={fieldErrors.phone}>
                      <input name="phone" value={form.phone} onChange={update} required />
                    </AuthField>
                  )}
                  {mode === 'register' && (
                    <AuthField label="Địa chỉ" errors={fieldErrors.address}>
                      <input name="address" value={form.address} onChange={update} required minLength="2" />
                    </AuthField>
                  )}
                  {mode === 'reset' && !resetToken && (
                    <AuthField label="Mã đặt lại mật khẩu" errors={fieldErrors.token}>
                      <input name="token" value={form.token} onChange={update} required autoComplete="off" />
                    </AuthField>
                  )}
                  {mode !== 'reset' && (
                    <AuthField label="Email" errors={fieldErrors.email}>
                      <input type="email" name="email" value={form.email} onChange={update} required />
                    </AuthField>
                  )}
                  {mode !== 'forgot' && (
                    <AuthField
                      label="Mật khẩu"
                      errors={fieldErrors.password}
                      hint={(mode === 'register' || mode === 'reset')
                        ? 'Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số.'
                        : null}
                    >
                      <input type="password" name="password" value={form.password} onChange={update} required minLength="8" />
                    </AuthField>
                  )}
                  {(mode === 'register' || mode === 'reset') && (
                    <AuthField label="Xác nhận mật khẩu" errors={fieldErrors.confirmPassword}>
                      <input type="password" name="confirmPassword" value={form.confirmPassword} onChange={update} required minLength="8" />
                    </AuthField>
                  )}
                </>
              )}
              <button
                type="submit"
                disabled={loading || (mode === 'verify' && (
                  form.otp.length !== 6
                  || otpLockSecondsRemaining > 0
                  || Boolean(verificationExpiresAt && otpSecondsRemaining === 0)
                ))}
              >
                {loading
                  ? 'Đang xử lý...'
                  : mode === 'verify'
                    ? 'Xác minh email'
                    : mode === 'register'
                      ? 'Tạo tài khoản'
                      : mode === 'forgot'
                        ? 'Gửi yêu cầu'
                        : mode === 'reset'
                          ? 'Đổi mật khẩu'
                          : 'Đăng nhập'}
              </button>
            </form>
            {mode === 'verify' && (
              <div className="auth-links">
                <button
                  className="link"
                  type="button"
                  onClick={resendEmailOtp}
                  disabled={loading || resendingOtp || otpSecondsRemaining > 0}
                >
                  {resendingOtp
                    ? 'Đang gửi...'
                    : otpSecondsRemaining > 0
                      ? `Gửi lại OTP sau ${formatCountdown(otpSecondsRemaining)}`
                      : 'Gửi lại OTP'}
                </button>
                <button className="link" type="button" onClick={() => changeMode('login')}>Quay lại đăng nhập</button>
              </div>
            )}
            {mode === 'login' && <button className="link" onClick={() => changeMode('forgot')}>Quên mật khẩu?</button>}
            {(mode === 'forgot' || mode === 'reset') && <button className="link" onClick={() => changeMode('login')}>Quay lại đăng nhập</button>}
            {message && <p className="success">{message}</p>}
            {error && <p className="error">{error}</p>}
          </section>
        </main>
      )}
    </AppLayout>
  )
}

export default App
