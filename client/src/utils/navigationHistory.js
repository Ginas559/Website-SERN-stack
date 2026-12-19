const VALID_TABS = new Set(['books', 'cart', 'wishlist', 'orders', 'checkout', 'admin', 'shipper', 'manager-staff', 'employee-orders', 'account', 'chat', 'community'])
const VALID_ADMIN_TABS = new Set(['overview', 'books', 'categories', 'orders', 'promotions', 'users', 'branches', 'reviews', 'audit-logs'])
// KAN-203: AdminDashboard dùng chung, tab admin khả dụng theo vai trò. Tab đầu tiên là mặc định.
export const ALLOWED_ADMIN_TABS_BY_ROLE = {
  Admin: ['overview', 'books', 'categories', 'orders', 'promotions', 'users', 'branches', 'reviews', 'audit-logs'],
  Manager: ['overview', 'orders', 'users', 'branches'],
  Employee: ['orders', 'branches'],
}
const MAX_INT32 = 2147483647

// KAN-203 Phase 3: chỉ Guest (chưa đăng nhập) và Customer được dùng tính năng mua sắm
// (giỏ hàng, yêu thích, đơn mua, checkout). Mọi nơi cần check đều gọi helper này.
export function canUseShoppingFeatures(user = null) {
  return !user || user.role === 'Customer'
}

function parsePositiveIntId(rawValue) {
  const str = String(rawValue ?? '').trim()
  if (!/^\d+$/.test(str)) return null
  const num = Number(str)
  return Number.isSafeInteger(num) && num > 0 && num <= MAX_INT32 ? num : null
}

export function isPaymentReturnUrl(pathname = '', search = '') {
  return String(search || '').includes('vnp_SecureHash') || String(pathname || '').includes('/payment/vnpay-return')
}

export function getAppBasePath(pathname = '/') {
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('/payment/vnpay-return')) {
    return '/'
  }
  return pathname
}

export function parseRouteFromSearch(search = '') {
  const params = new URLSearchParams(search || '')
  const rawTab = params.get('tab')
  const tab = VALID_TABS.has(rawTab) ? rawTab : 'books'
  const bookId = tab === 'books' ? parsePositiveIntId(params.get('bookId')) : null
  const rawAdminTab = params.get('adminTab')
  const adminTab = tab === 'admin' && VALID_ADMIN_TABS.has(rawAdminTab)
    ? rawAdminTab
    : 'overview'
  return { tab, bookId, adminTab }
}

export function sanitizeRoute(route, {
  hasAdminRole = false,
  isCustomer = false,
  isShipper = false,
  isManager = false,
  isEmployee = false,
  hasUser = false,
  hasCheckoutItems = false,
} = {}) {
  const tab = VALID_TABS.has(route?.tab) ? route.tab : 'books'
  const canAccessAdminDashboard = hasAdminRole || isManager || isEmployee
  // KAN-203 Phase 3: Shipper chỉ vào được shipper + account, mọi tab khác đẩy về shipper
  if (isShipper && tab !== 'shipper' && tab !== 'account') {
    return { tab: 'shipper', bookId: null, adminTab: 'overview' }
  }
  // KAN-203 Phase 3: Admin/Manager/Employee không dùng tính năng mua sắm
  if (canAccessAdminDashboard && (tab === 'cart' || tab === 'wishlist' || tab === 'orders' || tab === 'checkout')) {
    const role = hasAdminRole ? 'Admin' : isManager ? 'Manager' : 'Employee'
    return { tab: 'admin', bookId: null, adminTab: ALLOWED_ADMIN_TABS_BY_ROLE[role][0] }
  }
  if (tab === 'admin' && !canAccessAdminDashboard) {
    return { tab: 'books', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'chat' && !(
    isCustomer
    || isEmployee
    || isManager
    || hasAdminRole
  )) {
    return { tab: hasUser ? 'account' : 'books', bookId: null, adminTab: 'overview' }
  }
  // KAN-203 Phase 3: Đơn mua chỉ dành cho Customer đã đăng nhập
  if (tab === 'orders' && !(hasUser && isCustomer)) {
    return { tab: 'account', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'shipper' && !isShipper) {
    return { tab: hasUser ? 'account' : 'books', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'manager-staff') {
    // KAN-203: route cũ của Manager Nay nằm trong AdminDashboard (tab Người dùng)
    if (isManager) return { tab: 'admin', bookId: null, adminTab: 'users' }
    return { tab: hasUser ? 'account' : 'books', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'employee-orders') {
    // KAN-203: route cũ của Employee Nay nằm trong AdminDashboard (tab Đơn hàng)
    if (isEmployee) return { tab: 'admin', bookId: null, adminTab: 'orders' }
    return { tab: hasUser ? 'account' : 'books', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'checkout' && !hasCheckoutItems) {
    return { tab: 'cart', bookId: null, adminTab: 'overview' }
  }
  if (tab === 'books') {
    return { tab: 'books', bookId: parsePositiveIntId(route?.bookId), adminTab: 'overview' }
  }
  if (tab === 'admin') {
    const role = hasAdminRole ? 'Admin' : isManager ? 'Manager' : 'Employee'
    const allowedTabs = ALLOWED_ADMIN_TABS_BY_ROLE[role] || ALLOWED_ADMIN_TABS_BY_ROLE.Admin
    const adminTab = allowedTabs.includes(route?.adminTab) ? route.adminTab : allowedTabs[0]
    return { tab: 'admin', bookId: null, adminTab }
  }
  return { tab, bookId: null, adminTab: 'overview' }
}

export function buildRouteUrl(route, pathname = '/') {
  const basePath = getAppBasePath(pathname)
  if (!route || (route.tab === 'books' && !route.bookId)) {
    return basePath
  }
  const params = new URLSearchParams()
  params.set('tab', route.tab)
  if (route.tab === 'books' && route.bookId) {
    params.set('bookId', String(route.bookId))
  }
  if (route.tab === 'admin') {
    params.set('adminTab', VALID_ADMIN_TABS.has(route.adminTab) ? route.adminTab : 'overview')
  }
  return `${basePath}?${params.toString()}`
}

export function syncBrowserUrl(route, { replace = false } = {}) {
  if (typeof window === 'undefined' || !window.history) return
  try {
    const nextUrl = buildRouteUrl(route, window.location.pathname)
    const currentUrl = `${window.location.pathname}${window.location.search}`
    if (nextUrl === currentUrl) return
    window.history[replace ? 'replaceState' : 'pushState'](route, document.title, nextUrl)
  } catch {
    return
  }
}
