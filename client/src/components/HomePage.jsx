import { useEffect, useState } from 'react'
import bookService from '../services/bookService'
import communityService from '../services/communityService'
import discountService from '../services/discountService'
import branchService from '../services/branchService'
import { calculateDiscountedUnitPrice } from '../utils/pricing'
import { formatCurrency } from '../utils/formatters'
import { formatRelativeTime } from '../utils/relativeTime'
import { topicLabel } from '../utils/communityTopics'
import { BookIcon, FlameIcon, MaterialCommunityIcon, ShieldCheckIcon, StarIcon, TagIcon, TruckIcon } from './common/Icons'
import './HomePage.css'

const COPY_FEEDBACK_MS = 2000
const RANK_TABS = [
  { key: 'discountBooks', label: 'Ưu đãi hot' },
  { key: 'newestBooks', label: 'Mới lên kệ' },
  { key: 'affordableBooks', label: 'Giá tốt' },
]
const POLICY_ROWS = [
  { label: 'Vận chuyển', value: 'Giao hàng nội thành & GHN toàn quốc' },
  { label: 'Thanh toán', value: 'VNPay & COD an toàn' },
  { label: 'Đổi trả', value: 'Đổi trả linh hoạt trong 7 ngày' },
  { label: 'Hỗ trợ', value: 'Tư vấn trực tuyến' },
]
const HERO_SLOTS = ['hero-book-left', 'hero-book-right', 'hero-book-center']
const EMPTY_CONTENT = {
  discountBooks: [],
  newestBooks: [],
  affordableBooks: [],
  posts: [],
  discounts: [],
  branches: [],
}
const noop = () => {}

// axiosClient đã trả về response.data, nên body thực tế là { books } / { discounts } / { status, data: [...] }.
// Đọc theo danh sách đường dẫn ưu tiên để tương thích cả hai dạng bọc.
function pickList(result, paths) {
  for (const path of paths) {
    const value = path.split('.').reduce((current, key) => current?.[key], result)
    if (Array.isArray(value)) return value
  }
  return []
}

function readSettled(settled, paths) {
  return settled?.status === 'fulfilled' ? pickList(settled.value, paths) : []
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value) || 0))
}

// Đồng bộ với BookCard: khi flash sale đang hoạt động thì ưu tiên flash_sale_discount.
function getDiscount(book) {
  if (book?.flashSaleActive && Number(book.flash_sale_discount) > 0) {
    return clampPercent(book.flash_sale_discount)
  }
  return clampPercent(book?.effectiveDiscount ?? book?.discount)
}

function getPrice(book) {
  return calculateDiscountedUnitPrice(book?.price, getDiscount(book))
}

function getCategoryNames(book) {
  return (Array.isArray(book?.categories) ? book.categories : [])
    .map((category) => category?.name)
    .filter(Boolean)
    .join(', ')
}

function getVoucherLabel(discount) {
  if (discount.description) return discount.description
  return discount.discount_type === 'FIXED'
    ? `Giảm ${formatCurrency(discount.value)}`
    : `Giảm ${discount.value}%`
}

function Cover({ book, className = '' }) {
  const src = book?.image || ''
  // Lưu URL ảnh bị lỗi: khi book.image đổi sang URL khác thì lỗi cũ tự động hết hiệu lực.
  const [failedSrc, setFailedSrc] = useState('')
  const imgError = Boolean(src) && failedSrc === src

  if (src && !imgError) {
    return (
      <img
        className={className}
        src={src}
        alt={book.title || 'Bìa sách'}
        loading="lazy"
        onError={() => setFailedSrc(src)}
      />
    )
  }
  return (
    <div className={`${className} home-cover-fallback`} role="img" aria-label={book?.title ? `Chưa có ảnh bìa: ${book.title}` : 'Chưa có ảnh bìa'}>
      <BookIcon size={32} />
    </div>
  )
}

function SkeletonRows({ count = 1, className = '' }) {
  return Array.from({ length: count }, (_, index) => (
    <span key={index} className={`home-skeleton ${className}`} aria-hidden="true" />
  ))
}

function SectionHeading({ icon, title, linkLabel, onLink, actions = null }) {
  return (
    <div className="home-heading">
      <div className="home-heading-title">
        <span className="home-heading-icon" aria-hidden="true">{icon}</span>
        <h2>{title}</h2>
      </div>
      {actions}
      {linkLabel && (
        <button type="button" className="home-text-link" onClick={onLink}>{linkLabel}</button>
      )}
    </div>
  )
}

export default function HomePage({
  onSelectBook = noop,
  onBrowseBooks = noop,
  onNavigate = noop,
  publicCategories = [],
  canShop = true,
}) {
  const [content, setContent] = useState(EMPTY_CONTENT)
  const [loading, setLoading] = useState(true)
  const [rankTab, setRankTab] = useState('discountBooks')
  const [spotlightIndex, setSpotlightIndex] = useState(0)
  const [copiedCode, setCopiedCode] = useState('')

  useEffect(() => {
    let active = true
    Promise.allSettled([
      bookService.getPublicBooks({ sort: 'discount', limit: 8 }),
      bookService.getPublicBooks({ sort: 'newest', limit: 8 }),
      bookService.getPublicBooks({ sort: 'price_asc', limit: 5 }),
      communityService.getPosts({ page: 1, limit: 6, sort: 'newest' }),
      discountService.getActiveDiscounts({ page: 1, limit: 3 }),
      branchService.getPublicBranches(),
    ]).then(([discountBooks, newestBooks, affordableBooks, posts, discounts, branches]) => {
      if (!active) return
      setContent({
        discountBooks: readSettled(discountBooks, ['books', 'data.books']),
        newestBooks: readSettled(newestBooks, ['books', 'data.books']),
        affordableBooks: readSettled(affordableBooks, ['books', 'data.books']),
        posts: readSettled(posts, ['posts', 'data.posts']),
        discounts: readSettled(discounts, ['discounts', 'data.discounts']),
        branches: readSettled(branches, ['data', 'data.branches', 'branches']),
      })
      setLoading(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!copiedCode) return undefined
    const timer = window.setTimeout(() => setCopiedCode(''), COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [copiedCode])

  const spotlightBooks = content.discountBooks.length ? content.discountBooks : content.newestBooks
  const spotlightCount = spotlightBooks.length
  const spotlight = spotlightCount ? spotlightBooks[spotlightIndex % spotlightCount] : null
  const shiftSpotlight = (step) => {
    if (!spotlightCount) return
    setSpotlightIndex((index) => (index + step + spotlightCount) % spotlightCount)
  }
  const rankedBooks = (content[rankTab] || []).slice(0, 5)
  const categories = (Array.isArray(publicCategories) ? publicCategories : []).slice(0, 8)
  const heroBooks = spotlightBooks.slice(0, 3)
  const newBooks = content.newestBooks.slice(0, 8)
  const branches = content.branches.filter((branch) => branch.is_active === undefined || Number(branch.is_active) === 1)

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(code)
    } catch {
      setCopiedCode('')
    }
  }

  return (
    <div className="home-page">
      {/* Section 1 — Editorial hero */}
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="home-hero-copy">
          <span className="home-eyebrow">BookStore</span>
          <h1 id="home-hero-title">
            Mở trang sách hay<br />Chạm thế giới mới
          </h1>
          <p>
            Mỗi trang sách mở ra một góc nhìn mới. Khám phá những đầu sách được chọn lọc
            cho hành trình đọc của riêng bạn.
          </p>
          <div className="home-hero-actions">
            <button type="button" className="home-button primary" onClick={() => onBrowseBooks()}>
              Khám phá tủ sách
            </button>
            <button type="button" className="home-button secondary" onClick={() => onNavigate({ tab: 'community' })}>
              Góc cộng đồng
            </button>
          </div>
          <ul className="home-trust" aria-label="Cam kết dịch vụ">
            <li>100% Chính hãng</li>
            <li>Giao nhanh 1-2 ngày</li>
            <li>Đổi trả 7 ngày</li>
          </ul>
        </div>
        <div className="home-hero-art">
          <span className="hero-orbit" aria-hidden="true" />
          {HERO_SLOTS.map((slot, index) => {
            const book = heroBooks[index]
            return (
              <button
                type="button"
                key={slot}
                className={`hero-book ${slot}`}
                disabled={!book}
                onClick={() => book && onSelectBook(book.id)}
                aria-label={book ? book.title : 'Sách đang được cập nhật'}
              >
                {book ? <Cover book={book} /> : (
                  <span className="hero-placeholder"><BookIcon size={40} /><span>BookStore</span></span>
                )}
              </button>
            )
          })}
          <p className="hero-note">Một cuốn sách,<br />một thế giới mới</p>
        </div>
      </section>

      {/* Section 2 — Spotlight (60%) + Ranking (40%) */}
      <section className="home-split home-feature-split" aria-label="Sách nổi bật và bảng xếp hạng">
        <article className="home-panel spotlight-panel">
          <SectionHeading
            icon={<StarIcon size={19} />}
            title="Sách nổi bật hôm nay"
            actions={(
              <div className="spotlight-controls">
                <button type="button" aria-label="Sách trước" onClick={() => shiftSpotlight(-1)} disabled={spotlightCount < 2}>‹</button>
                <button type="button" aria-label="Sách tiếp theo" onClick={() => shiftSpotlight(1)} disabled={spotlightCount < 2}>›</button>
              </div>
            )}
          />
          {loading ? (
            <div className="spotlight-card spotlight-loading" aria-busy="true">
              <SkeletonRows className="skeleton-cover" />
              <div className="spotlight-info">
                <SkeletonRows count={3} className="skeleton-line" />
              </div>
            </div>
          ) : spotlight ? (
            <div className="spotlight-card">
              <button type="button" className="spotlight-cover-wrap" onClick={() => onSelectBook(spotlight.id)} aria-label={`Xem ${spotlight.title}`}>
                <Cover book={spotlight} className="spotlight-cover" />
                {getDiscount(spotlight) > 0 && (
                  <span className="home-sale-badge">
                    {spotlight.flashSaleActive ? 'Flash Sale ' : ''}-{getDiscount(spotlight)}%
                  </span>
                )}
              </button>
              <div className="spotlight-info">
                <h3 className="spotlight-title">{spotlight.title}</h3>
                <span className="home-author">{spotlight.author}</span>
                {getCategoryNames(spotlight) && <span className="home-category-tag">{getCategoryNames(spotlight)}</span>}
                <p>{spotlight.description || 'Khám phá câu chuyện và góc nhìn mới qua từng trang sách.'}</p>
                <div className="home-prices">
                  <strong>{formatCurrency(getPrice(spotlight))}</strong>
                  {getDiscount(spotlight) > 0 && <del>{formatCurrency(spotlight.price)}</del>}
                </div>
                <button type="button" className="home-button primary" onClick={() => onSelectBook(spotlight.id)}>
                  Xem chi tiết →
                </button>
              </div>
            </div>
          ) : (
            <p className="home-empty">Đang tìm những cuốn sách dành cho bạn.</p>
          )}
        </article>

        <article className="home-panel ranking-panel">
          <SectionHeading icon={<FlameIcon size={19} />} title="Bảng xếp hạng nổi bật" />
          <div className="home-segmented" role="tablist" aria-label="Bảng xếp hạng">
            {RANK_TABS.map((tab) => (
              <button
                type="button"
                role="tab"
                key={tab.key}
                aria-selected={rankTab === tab.key}
                className={rankTab === tab.key ? 'selected' : ''}
                onClick={() => setRankTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {loading ? (
            <div className="rank-skeleton" aria-busy="true">
              <SkeletonRows count={5} className="skeleton-row" />
            </div>
          ) : rankedBooks.length ? (
            <ol className="rank-list">
              {rankedBooks.map((book, index) => (
                <li key={book.id}>
                  <span className={`rank-number rank-${index + 1}`}>#{index + 1}</span>
                  <button type="button" className="rank-cover-button" onClick={() => onSelectBook(book.id)} aria-label={`Xem ${book.title}`}>
                    <Cover book={book} className="rank-cover" />
                  </button>
                  <button type="button" className="rank-title" onClick={() => onSelectBook(book.id)}>
                    <strong>{book.title}</strong>
                    <small>{book.author}</small>
                  </button>
                  <span className="rank-price">
                    {formatCurrency(getPrice(book))}
                    {getDiscount(book) > 0 && <small>-{getDiscount(book)}%</small>}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="home-empty">Bảng xếp hạng đang được cập nhật.</p>
          )}
          <button type="button" className="home-text-link rank-link" onClick={() => onBrowseBooks()}>
            Xem toàn bộ cửa hàng →
          </button>
        </article>
      </section>

      {/* Section 3 — Categories strip */}
      <section className="home-panel home-section" aria-label="Khám phá theo thể loại">
        <SectionHeading
          icon={<BookIcon size={19} />}
          title="Khám phá theo thể loại"
          linkLabel="Xem tất cả thể loại →"
          onLink={() => onBrowseBooks()}
        />
        {categories.length ? (
          <div className="category-grid">
            {categories.map((category, index) => (
              <button
                type="button"
                className="category-card"
                key={category.id}
                onClick={() => onBrowseBooks({ categoryId: String(category.id) })}
              >
                <span className={`category-symbol category-symbol-${index % 4}`} aria-hidden="true">
                  <BookIcon size={19} />
                </span>
                <span className="category-text">
                  <strong>{category.name}</strong>
                  <small>Khám phá đầu sách</small>
                </span>
                <span className="category-arrow" aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="home-empty">Thể loại sách sẽ sớm được cập nhật.</p>
        )}
      </section>

      {/* Section 4 — New arrivals (65%) + Community feed (35%) */}
      <section className="home-split home-new-split" aria-label="Sách mới và cộng đồng">
        <article className="home-panel new-books-panel">
          <SectionHeading
            icon={<BookIcon size={19} />}
            title="Sách mới lên kệ"
            linkLabel="Khám phá thêm →"
            onLink={() => onBrowseBooks({ sort: 'newest' })}
          />
          <p className="home-tagline">Thêm một cuốn sách, thêm một thế giới để yêu.</p>
          {loading ? (
            <div className="new-books-grid" aria-busy="true">
              <SkeletonRows count={8} className="skeleton-card" />
            </div>
          ) : newBooks.length ? (
            <div className="new-books-grid">
              {newBooks.map((book) => (
                <button type="button" key={book.id} className="new-book-card" onClick={() => onSelectBook(book.id)}>
                  <span className="new-book-cover-wrap">
                    <Cover book={book} className="new-book-cover" />
                    <span className={book.flashSaleActive ? 'home-sale-badge' : 'new-pill'}>
                      {book.flashSaleActive ? `Flash Sale -${getDiscount(book)}%` : 'Mới lên kệ'}
                    </span>
                  </span>
                  <strong className="new-book-title">{book.title}</strong>
                  <small className="new-book-category">{getCategoryNames(book) || book.author}</small>
                  <span className="new-book-price">{formatCurrency(getPrice(book))}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="home-empty">Sách mới sẽ xuất hiện tại đây.</p>
          )}
        </article>

        <article className="home-panel community-panel">
          <SectionHeading
            icon={<MaterialCommunityIcon name="account-group-outline" size={20} />}
            title="Cộng đồng đang bàn luận"
            linkLabel="Vào cộng đồng →"
            onLink={() => onNavigate({ tab: 'community' })}
          />
          {loading ? (
            <div className="skeleton-stack" aria-busy="true">
              <SkeletonRows count={4} className="skeleton-line" />
            </div>
          ) : content.posts.length ? (
            <ol className="community-feed">
              {content.posts.slice(0, 6).map((post, index) => (
                <li key={post.id ?? index}>
                  <span className="feed-index" aria-hidden="true">{index + 1}</span>
                  <button type="button" className="feed-post" onClick={() => onNavigate({ tab: 'community' })}>
                    <strong>{String(post.content || '').slice(0, 120)}</strong>
                    <span>
                      {post.author?.fullName || post.author?.username || 'Thành viên'}
                      <em className="feed-topic">{topicLabel(post.topic)}</em>
                    </span>
                  </button>
                  <time dateTime={post.createdAt || ''}>{formatRelativeTime(post.createdAt)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="home-empty">Chưa có bài viết mới trong cộng đồng.</p>
          )}
        </article>
      </section>

      {/* Section 5 — Vouchers & flash sale callout */}
      <section className="home-panel home-section offers-section" aria-labelledby="home-offers-title">
        <SectionHeading icon={<TagIcon size={19} />} title="Ưu đãi & Mã giảm giá" />
        <p className="home-tagline">Một chút ưu đãi cho hành trình đọc thêm vui.</p>
        <div className="offers-layout">
          <div className="voucher-grid">
            {loading && <SkeletonRows count={3} className="skeleton-voucher" />}
            {!loading && content.discounts.slice(0, 3).map((discount) => (
              <article className="voucher-card" key={discount.id ?? discount.code}>
                <span className="voucher-hot">Hot</span>
                <strong>{getVoucherLabel(discount)}</strong>
                <code>{discount.code}</code>
                <small>Đơn tối thiểu {formatCurrency(discount.minimumOrderValue)}</small>
                <button type="button" className="home-button secondary" onClick={() => handleCopyCode(discount.code)}>
                  {copiedCode === discount.code ? 'Đã sao chép' : 'Sao chép mã'}
                </button>
              </article>
            ))}
            {!loading && !content.discounts.length && (
              <p className="home-empty voucher-empty">
                Chưa có mã giảm giá đang hoạt động. Hãy khám phá những cuốn sách đang được giảm giá.
              </p>
            )}
            {!loading && content.discounts.length > 0 && (
              <p className="voucher-note">
                {canShop ? 'Áp dụng mã khi thanh toán đơn mua.' : 'Mã giảm giá dành cho khách hàng mua sắm.'}
              </p>
            )}
          </div>
          <aside className="sale-callout">
            <span className="sale-callout-icon" aria-hidden="true"><FlameIcon size={22} /></span>
            <h3 id="home-offers-title">Flash Sale & Ưu đãi cửa hàng</h3>
            <p>Những tựa sách được chọn với mức giá hấp dẫn đang chờ bạn.</p>
            <button type="button" className="home-button primary" onClick={() => onBrowseBooks({ sort: 'discount' })}>
              Săn ưu đãi ngay →
            </button>
          </aside>
        </div>
      </section>

      {/* Section 6 — Policies (55%) + Branches (45%) */}
      <section className="home-split home-service-split" aria-label="Chính sách và chi nhánh">
        <article className="home-panel policy-panel">
          <SectionHeading icon={<ShieldCheckIcon size={19} />} title="Chính sách mua sắm tại BookStore" />
          <span className="policy-highlight"><ShieldCheckIcon size={16} /> 100% Sách chính hãng</span>
          <dl className="policy-list">
            {POLICY_ROWS.map((row) => (
              <div key={row.label}>
                <dt>{row.label === 'Vận chuyển' && <TruckIcon size={16} />}{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </article>

        <article className="home-panel branches-panel">
          <SectionHeading icon={<MaterialCommunityIcon name="map-marker" size={19} />} title="Hệ thống chi nhánh" />
          {loading ? (
            <div className="skeleton-stack" aria-busy="true">
              <SkeletonRows count={3} className="skeleton-line" />
            </div>
          ) : branches.length ? (
            <ul className="branch-list">
              {branches.map((branch, index) => (
                <li key={branch.id ?? index}>
                  <span className="branch-number">{index + 1}</span>
                  <span>
                    <strong>{branch.name}</strong>
                    <small>{branch.address}</small>
                    {branch.phone && <small>ĐT: {branch.phone}</small>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-empty">Thông tin chi nhánh đang được cập nhật.</p>
          )}
        </article>
      </section>
    </div>
  )
}
