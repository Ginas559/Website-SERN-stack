import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HomePage from '../components/HomePage'
import bookService from '../services/bookService'
import communityService from '../services/communityService'
import discountService from '../services/discountService'
import branchService from '../services/branchService'

vi.mock('../services/bookService', () => ({
  default: { getPublicBooks: vi.fn() },
}))
vi.mock('../services/communityService', () => ({
  default: { getPosts: vi.fn() },
}))
vi.mock('../services/discountService', () => ({
  default: { getActiveDiscounts: vi.fn() },
}))
vi.mock('../services/branchService', () => ({
  default: { getPublicBranches: vi.fn() },
}))

const saleBooks = [
  { id: 1, title: 'Sách ưu đãi đầu tiên', author: 'Tác giả A', price: 120000, discount: 10, image: '/cover-1.jpg', categories: [{ name: 'Văn học' }] },
  { id: 2, title: 'Sách ưu đãi thứ hai', author: 'Tác giả B', price: 90000, discount: 0 },
]
const newBooks = [
  { id: 3, title: 'Sách mới đầu tiên', author: 'Tác giả C', price: 150000, discount: 0, categories: [{ name: 'Thiếu nhi' }] },
  { id: 4, title: 'Sách mới thứ hai', author: 'Tác giả D', price: 80000, discount: 0 },
]
const affordableBooks = [
  { id: 5, title: 'Sách giá tốt', author: 'Tác giả E', price: 45000, discount: 0 },
]

function setSuccessfulResponses() {
  bookService.getPublicBooks.mockImplementation(({ sort }) => Promise.resolve({
    books: sort === 'discount' ? saleBooks : sort === 'newest' ? newBooks : affordableBooks,
  }))
  communityService.getPosts.mockResolvedValue({
    posts: [{
      id: 21,
      content: 'Cùng chia sẻ những cuốn sách yêu thích nhé',
      topic: 'BOOK_REVIEW',
      createdAt: new Date().toISOString(),
      author: { fullName: 'Độc giả' },
    }],
  })
  discountService.getActiveDiscounts.mockResolvedValue({
    discounts: [{
      id: 31,
      code: 'DOCSACH10',
      description: 'Giảm 10% toàn đơn',
      value: 10,
      discount_type: 'PERCENT',
      minimumOrderValue: 100000,
    }],
  })
  branchService.getPublicBranches.mockResolvedValue({
    status: 'success',
    data: [{ id: 41, name: 'Chi nhánh trung tâm', address: '123 Đường Sách', phone: '0900000000', is_active: 1 }],
  })
}

// Chờ dữ liệu từ service đã render (voucher code chỉ xuất hiện sau khi fetch xong).
async function waitForLoadedContent() {
  return screen.findByText('DOCSACH10')
}

function getRankingPanel() {
  return screen.getByRole('tablist', { name: 'Bảng xếp hạng' }).closest('article')
}

function getSpotlightPanel() {
  return document.querySelector('.spotlight-panel')
}

beforeEach(() => {
  vi.clearAllMocks()
  setSuccessfulResponses()
})

afterEach(() => cleanup())

describe('HomePage', () => {
  it('renders all six sections from public service data', async () => {
    render(<HomePage publicCategories={[{ id: 7, name: 'Văn học' }]} />)
    await waitForLoadedContent()

    expect(document.querySelectorAll('.home-page > section')).toHaveLength(6)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Mở trang sách hay')
    expect(screen.getByRole('heading', { name: 'Sách nổi bật hôm nay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bảng xếp hạng nổi bật' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Khám phá theo thể loại' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sách mới lên kệ' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cộng đồng đang bàn luận' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ưu đãi & Mã giảm giá' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hệ thống chi nhánh' })).toBeInTheDocument()
    expect(screen.getByText('Chi nhánh trung tâm')).toBeInTheDocument()
    expect(screen.getByText('Cùng chia sẻ những cuốn sách yêu thích nhé')).toBeInTheDocument()

    expect(bookService.getPublicBooks).toHaveBeenCalledWith({ sort: 'discount', limit: 8 })
    expect(bookService.getPublicBooks).toHaveBeenCalledWith({ sort: 'newest', limit: 8 })
    expect(bookService.getPublicBooks).toHaveBeenCalledWith({ sort: 'price_asc', limit: 5 })
    expect(communityService.getPosts).toHaveBeenCalledWith({ page: 1, limit: 6, sort: 'newest' })
    expect(discountService.getActiveDiscounts).toHaveBeenCalledWith({ page: 1, limit: 3 })
    expect(branchService.getPublicBranches).toHaveBeenCalledTimes(1)
  })

  it('switches ranking tabs', async () => {
    const user = userEvent.setup()
    render(<HomePage />)
    await waitForLoadedContent()
    const ranking = within(getRankingPanel())

    expect(ranking.getByText('Sách ưu đãi đầu tiên')).toBeInTheDocument()

    await user.click(ranking.getByRole('tab', { name: 'Mới lên kệ' }))
    expect(ranking.getByRole('tab', { name: 'Mới lên kệ' })).toHaveAttribute('aria-selected', 'true')
    expect(ranking.getByText('Sách mới đầu tiên')).toBeInTheDocument()
    expect(ranking.queryByText('Sách ưu đãi đầu tiên')).not.toBeInTheDocument()

    await user.click(ranking.getByRole('tab', { name: 'Giá tốt' }))
    expect(ranking.getByText('Sách giá tốt')).toBeInTheDocument()

    await user.click(ranking.getByRole('tab', { name: 'Ưu đãi hot' }))
    expect(ranking.getByText('Sách ưu đãi thứ hai')).toBeInTheDocument()
  })

  it('uses flash-sale discount and price when flashSaleActive is true', async () => {
    const flashSaleBook = {
      id: 61,
      title: 'Sách Flash Sale',
      author: 'Tác giả Flash',
      price: 100000,
      discount: 10,
      flashSaleActive: true,
      flash_sale_discount: 30,
    }
    bookService.getPublicBooks.mockImplementation(({ sort }) => Promise.resolve({
      books: sort === 'discount' ? [flashSaleBook] : sort === 'newest' ? [] : [],
    }))

    render(<HomePage />)
    await waitForLoadedContent()

    const spotlight = within(getSpotlightPanel())
    expect(spotlight.getByText('Flash Sale -30%')).toBeInTheDocument()
    expect(spotlight.getByText('70.000 đ')).toBeInTheDocument()
    expect(spotlight.getByText('100.000 đ')).toBeInTheDocument()
    expect(within(getRankingPanel()).getByText('-30%')).toBeInTheDocument()
  })

  it('moves the spotlight carousel with previous and next controls', async () => {
    const user = userEvent.setup()
    render(<HomePage />)
    await waitForLoadedContent()
    const spotlight = within(getSpotlightPanel())

    expect(spotlight.getByRole('heading', { level: 3 }).textContent).toBe('Sách ưu đãi đầu tiên')

    await user.click(spotlight.getByRole('button', { name: 'Sách tiếp theo' }))
    expect(spotlight.getByRole('heading', { level: 3 }).textContent).toBe('Sách ưu đãi thứ hai')

    await user.click(spotlight.getByRole('button', { name: 'Sách trước' }))
    expect(spotlight.getByRole('heading', { level: 3 }).textContent).toBe('Sách ưu đãi đầu tiên')
  })

  it('opens a book, browses by category and copies a voucher code', async () => {
    const user = userEvent.setup()
    const onSelectBook = vi.fn()
    const onBrowseBooks = vi.fn()
    const clipboardWrite = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboardWrite } })
    render(
      <HomePage
        onSelectBook={onSelectBook}
        onBrowseBooks={onBrowseBooks}
        publicCategories={[{ id: 7, name: 'Văn học' }]}
      />
    )
    await waitForLoadedContent()

    await user.click(within(getSpotlightPanel()).getByRole('button', { name: 'Xem chi tiết →' }))
    expect(onSelectBook).toHaveBeenCalledWith(1)

    await user.click(screen.getByRole('button', { name: /Văn học.*Khám phá đầu sách/ }))
    expect(onBrowseBooks).toHaveBeenCalledWith({ categoryId: '7' })

    await user.click(screen.getByRole('button', { name: 'Sao chép mã' }))
    expect(clipboardWrite).toHaveBeenCalledWith('DOCSACH10')
    expect(await screen.findByRole('button', { name: 'Đã sao chép' })).toBeInTheDocument()
  })

  it('keeps the other sections rendered when one public API rejects', async () => {
    communityService.getPosts.mockRejectedValueOnce(new Error('service unavailable'))
    render(<HomePage publicCategories={[{ id: 7, name: 'Văn học' }]} />)
    await waitForLoadedContent()

    expect(screen.getByText('Chưa có bài viết mới trong cộng đồng.')).toBeInTheDocument()
    expect(screen.getByText('Sách ưu đãi đầu tiên', { selector: '.spotlight-title' })).toBeInTheDocument()
    expect(screen.getByText('Chi nhánh trung tâm')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hệ thống chi nhánh' })).toBeInTheDocument()
  })
})
