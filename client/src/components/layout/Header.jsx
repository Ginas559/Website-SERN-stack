import { useState } from 'react'
import {
  BookIcon,
  CartIcon,
  HeartIcon,
  MessageSquareIcon,
  PackageIcon,
  ShieldCheckIcon,
  UserIcon,
  MaterialCommunityIcon,
} from '../common/Icons'
import NotificationBell from '../NotificationBell'
import BookStoreMark from '../common/BookStoreMark'
import './Header.css'

export default function Header({
  activeTab,
  navigateTo,
  cartBadgeCount = 0,
  wishlistBadgeCount = 0,
  user = null,
  hasAdminRole = false,
  isShipper = false,
  isManager = false,
  isEmployee = false,
  onQuickSearch = null,
}) {
  const [searchValue, setSearchValue] = useState('')

  const handleSearchSubmit = (e) => {
    e.preventDefault()
    if (typeof onQuickSearch === 'function') {
      onQuickSearch(searchValue)
    } else if (typeof navigateTo === 'function') {
      navigateTo({ tab: 'books', bookId: null })
    }
  }

  const accountDisplayLabel = user?.fullName
    ? user.fullName.length > 12
      ? 'Tài khoản'
      : user.fullName
    : user?.username || 'Tài khoản'

  return (
    <header className="lumina-header-root">
      <div className="lumina-topbar">
        <div className="lumina-topbar-container">
          <div className="lumina-topbar-left">
            <span className="topbar-item">
              <MaterialCommunityIcon name="phone" className="topbar-icon" size={14} />
              <span className="topbar-text">1900 8386</span>
            </span>
            <span className="topbar-divider">•</span>
            <span className="topbar-item">
              <MaterialCommunityIcon name="email" className="topbar-icon" size={14} />
              <span className="topbar-text">bookstore@gmail.com</span>
            </span>
          </div>
          <div className="lumina-topbar-right">
            <span className="topbar-item">
              <MaterialCommunityIcon name="map-marker" className="topbar-icon" size={14} />
              <span className="topbar-text">
                1 Võ Văn Ngân, Phường Linh Trung, Thủ Đức, TP. Hồ Chí Minh
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="lumina-main-header">
        <div className="lumina-header-container">
          <div
            className="lumina-brand"
            onClick={() => navigateTo({ tab: 'books', bookId: null })}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') navigateTo({ tab: 'books', bookId: null })
            }}
          >
            <div className="brand-logo-icon">
              <BookStoreMark />
            </div>
            <span className="brand-name">BookStore</span>
          </div>

          <form className="lumina-search-form" onSubmit={handleSearchSubmit}>
            <div className="search-input-wrap">
              <input
                type="text"
                className="lumina-search-input"
                placeholder="Tìm kiếm sách, tác giả, thể loại..."
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
              />
              <button type="button" className="lumina-search-btn" onClick={handleSearchSubmit}>
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <span>Tìm kiếm</span>
              </button>
            </div>
          </form>

          <nav className="lumina-nav-actions">
            <button
              type="button"
              className={`lumina-nav-pill-btn shop-pill ${activeTab === 'books' ? 'active' : ''}`}
              onClick={() => navigateTo({ tab: 'books', bookId: null })}
              title="Cửa hàng sách"
            >
              <BookIcon className="pill-icon" size={16} />
              <span className="pill-label">Cửa hàng sách</span>
            </button>

            <button
              type="button"
              className={`lumina-nav-pill-btn community-pill ${activeTab === 'community' ? 'active' : ''}`}
              onClick={() => navigateTo({ tab: 'community' })}
              title="Cộng đồng đọc sách"
            >
              <MaterialCommunityIcon name="account-group-outline" className="pill-icon" size={16} />
              <span className="pill-label">Cộng đồng</span>
            </button>

            <button
              type="button"
              className={`lumina-nav-pill-btn cart-pill ${activeTab === 'cart' ? 'active' : ''}`}
              onClick={() => navigateTo({ tab: 'cart' })}
              title="Giỏ hàng"
            >
              <CartIcon className="pill-icon" size={16} />
              <span className="pill-label">Giỏ hàng</span>
              <span className="pill-badge">{cartBadgeCount}</span>
            </button>

            <button
              type="button"
              className={`lumina-nav-pill-btn wishlist-pill ${activeTab === 'wishlist' ? 'active' : ''}`}
              onClick={() => navigateTo({ tab: 'wishlist' })}
              title="Danh sách yêu thích"
            >
              <HeartIcon className="pill-icon" size={16} />
              <span className="pill-label">Yêu thích</span>
              <span className="pill-badge wishlist-badge">{wishlistBadgeCount}</span>
            </button>

            {['Customer', 'Employee', 'Manager', 'Admin'].includes(user?.role) && (
              <button
                type="button"
                className={`lumina-nav-pill-btn chat-pill ${activeTab === 'chat' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'chat' })}
                title="Chat tư vấn"
              >
                <MessageSquareIcon className="pill-icon" size={16} />
                <span className="pill-label">Chat</span>
              </button>
            )}

            {user && !isEmployee && (
              <button
                type="button"
                className={`lumina-nav-pill-btn orders-pill ${activeTab === 'orders' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'orders' })}
                title="Lịch sử đơn mua"
              >
                <PackageIcon className="pill-icon" size={16} />
                <span className="pill-label">Đơn mua</span>
              </button>
            )}

            {isEmployee && (
              <button
                type="button"
                className={`lumina-nav-pill-btn shipper-pill ${activeTab === 'employee-orders' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'employee-orders' })}
                title="Quản lý đơn hàng chi nhánh"
              >
                <PackageIcon className="pill-icon" size={16} />
                <span className="pill-label">Đơn chi nhánh</span>
              </button>
            )}

            {hasAdminRole && (
              <button
                type="button"
                className={`lumina-nav-pill-btn admin-pill ${activeTab === 'admin' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'admin', adminTab: 'overview' })}
                title="Quản trị hệ thống"
              >
                <ShieldCheckIcon className="pill-icon" size={16} />
                <span className="pill-label">Quản trị</span>
              </button>
            )}

            {isManager && (
              <button
                type="button"
                className={`lumina-nav-pill-btn manager-pill ${activeTab === 'manager-staff' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'manager-staff' })}
                title="Danh sách nhân viên"
              >
                <UserIcon className="pill-icon" size={16} />
                <span className="pill-label">Nhân viên</span>
              </button>
            )}

            {isShipper && (
              <button
                type="button"
                className={`lumina-nav-pill-btn shipper-pill ${activeTab === 'shipper' ? 'active' : ''}`}
                onClick={() => navigateTo({ tab: 'shipper' })}
                title="Đơn giao được phân công"
              >
                <PackageIcon className="pill-icon" size={16} />
                <span className="pill-label">Giao hàng</span>
              </button>
            )}

            <NotificationBell user={user} navigateTo={navigateTo} />

            <button
              type="button"
              className={`lumina-nav-pill-btn account-pill ${activeTab === 'account' ? 'active' : ''}`}
              onClick={() => navigateTo({ tab: 'account' })}
              title="Tài khoản cá nhân"
            >
              <UserIcon className="pill-icon" size={16} />
              <span className="pill-text-truncate">{accountDisplayLabel}</span>
            </button>
          </nav>
        </div>
      </div>
    </header>
  )
}
