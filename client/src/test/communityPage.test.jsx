import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import communityService from '../services/communityService'
import bookService from '../services/bookService'
import CommunityPage from '../components/CommunityPage'

vi.mock('../services/communityService', () => ({
  default: {
    getPosts: vi.fn(),
    getHighlights: vi.fn(),
    getMemberProfile: vi.fn(),
    createPost: vi.fn(),
    updatePost: vi.fn(),
    deletePost: vi.fn(),
    toggleLike: vi.fn(),
    getComments: vi.fn(),
    createComment: vi.fn(),
    deleteComment: vi.fn(),
  },
}))

vi.mock('../services/bookService', () => ({
  default: { getPublicBooks: vi.fn() },
}))

const me = { id: 'user-1', role: 'Customer', fullName: 'Phuc Tien', username: 'phuc' }
const guestUser = null

const book = { id: 55, title: 'De Men Phieu Luu Ky', author: 'To Hoai', price: 100000, discount: 10, image: null }
const post = {
  id: 1,
  userId: 'user-1',
  topic: 'BOOK_REVIEW',
  content: 'Cuon sach rat hay, dang doc.',
  createdAt: '2026-06-10T09:00:00.000Z',
  imageUrl: null,
  author: { fullName: 'Phuc Tien', username: 'phuc', role: 'Customer', avatar: null },
  book,
  likeCount: 3,
  commentCount: 1,
  isLiked: false,
}
const highlights = {
  topics: [{ code: 'QA', label: 'Hoi dap', count: 4 }],
  topMembers: [{ id: 'm1', fullName: 'Thanh vien B', username: 'b', avatar: null, postCount: 5, totalLikes: 9 }],
  featuredPost: {
    id: 2,
    topic: 'FAVORITE_QUOTE',
    content: 'Mot trich dan noi bat trong tuan nay du dai hon mot tram hai muoi ky tu nen se bi cat ngat hien thi trong card noi bat tuan cua cot ben phai.',
    imageUrl: null,
    likeCount: 12,
    commentCount: 4,
  },
}

function renderPage(props = {}) {
  const navigateTo = props.navigateTo || vi.fn()
  render(<CommunityPage user={props.user === undefined ? me : props.user} navigateTo={navigateTo} />)
  return navigateTo
}

const memberProfile = {
  id: 'm1',
  fullName: 'Thanh vien B',
  username: 'b',
  role: 'Customer',
  avatar: null,
  postCount: 5,
  totalLikes: 9,
  totalComments: 2,
}

beforeEach(() => {
  communityService.getPosts.mockResolvedValue({ posts: [post], total: 1, page: 1 })
  communityService.getHighlights.mockResolvedValue(highlights)
  communityService.getMemberProfile.mockResolvedValue(memberProfile)
  bookService.getPublicBooks.mockResolvedValue({ status: 'success', data: { books: [book] } })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('CommunityPage', () => {
  it('luong 1: khach xem bang tin + highlights, loc chu de, tho ta tim/go modal thi yeu dang nhap khong goi API ghi', async () => {
    renderPage({ user: guestUser })

    expect(await screen.findByText('Cuon sach rat hay, dang doc.')).toBeTruthy()
    expect(screen.getByText('Hoi dap')).toBeTruthy()
    expect(screen.getByText('Thanh vien B')).toBeTruthy()
    expect(screen.getAllByText(/12 tim/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'Trích dẫn yêu thích' }))
    await waitFor(() => {
      expect(communityService.getPosts).toHaveBeenCalledWith(
        expect.objectContaining({ topic: 'FAVORITE_QUOTE' }),
      )
    })

    fireEvent.click(screen.getByRole('button', { name: /Thả tim/ }))
    expect(await screen.findByText('Bạn cần đăng nhập để tham gia Cộng đồng đọc sách.')).toBeTruthy()
    expect(communityService.toggleLike).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Chia sẻ cảm nhận đọc sách, trích dẫn hoặc hình ảnh...'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(communityService.createPost).not.toHaveBeenCalled()
  })

  it('luong 2: nguoi dung dang nhap tao bai via modal voi topic, noi dung, chon sach -> createPost va bai xuat hien tren feed', async () => {
    const created = { ...post, id: 9, content: 'Cảm nhận mới của tôi', book: null }
    communityService.createPost.mockResolvedValue(created)
    renderPage()

    fireEvent.click(screen.getByText('Chia sẻ cảm nhận đọc sách, trích dẫn hoặc hình ảnh...'))
    const dialog = await screen.findByRole('dialog')

    within(dialog).getByRole('button', { name: 'Gợi ý sách nên đọc' }).click()
    await userEvent.type(
      within(dialog).getByLabelText('Nội dung bài viết'),
      'Cảm nhận mới của tôi',
    )

    const bookSearch = within(dialog).getByPlaceholderText('Tìm tên sách hoặc tác giả...')
    await userEvent.type(bookSearch, 'de men')
    const bookOption = await waitFor(() => {
      const el = within(dialog).getByText('De Men Phieu Luu Ky')
      expect(el).toBeTruthy()
      return el
    })
    expect(bookService.getPublicBooks).toHaveBeenCalledWith({ search: 'de men', limit: 6 })
    fireEvent.click(within(dialog).getByRole('button', { name: /De Men Phieu Luu Ky/ }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Đăng bài' }))
    await waitFor(() => {
      expect(communityService.createPost).toHaveBeenCalledWith(expect.objectContaining({
        topic: 'BOOK_RECOMMENDATION',
        content: 'Cảm nhận mới của tôi',
        bookId: 55,
        imageFile: null,
      }))
    })
    expect(await screen.findByText('Cảm nhận mới của tôi')).toBeTruthy()
    expect(screen.getByText('Đã đăng bài viết lên cộng đồng.')).toBeTruthy()
    expect(bookOption).toBeTruthy()
  })

  it('luong 3: bam the sach trong card dieu huong toang tab books kem bookId', async () => {
    const navigateTo = renderPage()
    await screen.findByText('Cuon sach rat hay, dang doc.')

    fireEvent.click(screen.getByText('De Men Phieu Luu Ky'))
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'books', bookId: 55 })
  })

  it('luong 4: tha tim cap nhat so tim, mo binh gui va gui binh luan moi', async () => {
    communityService.toggleLike.mockResolvedValue({ postId: 1, liked: true, likeCount: 4 })
    communityService.getComments.mockResolvedValue({
      comments: [{ id: 10, userId: 'other-1', content: ' Minh dong y', author: { fullName: 'Nguoi khac', username: 'other' }, createdAt: '2026-06-10T10:00:00.000Z' }],
    })
    communityService.createComment.mockResolvedValue({
      id: 11,
      userId: 'user-1',
      content: 'Binh luan cua toi',
      author: { fullName: 'Phuc Tien', username: 'phuc' },
      createdAt: '2026-06-10T11:00:00.000Z',
    })
    renderPage()
    await screen.findByText('Cuon sach rat hay, dang doc.')

    fireEvent.click(screen.getByRole('button', { name: /Thả tim/ }))
    await waitFor(() => {
      expect(communityService.toggleLike).toHaveBeenCalledWith(1)
    })
    expect(await screen.findByText('4 tim')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /1 bình luận/ }))
    expect(await screen.findByText('Minh dong y')).toBeTruthy()
    expect(communityService.getComments).toHaveBeenCalledWith(1, { page: 1, limit: 50 })

    await userEvent.type(screen.getByPlaceholderText('Viết bình luận của bạn...'), 'Binh luan cua toi')
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }))
    await waitFor(() => {
      expect(communityService.createComment).toHaveBeenCalledWith(1, { content: 'Binh luan cua toi' })
    })
    expect(await screen.findByText('Binh luan cua toi')).toBeTruthy()
    expect(screen.getByRole('button', { name: /2 bình luận/ })).toBeTruthy()
  })

  it('luong 5: chu bai xoa bai qua menu -> deletePost, bai bien mat khoi feed', async () => {
    communityService.deletePost.mockResolvedValue({ deleted: true, postId: 1 })
    renderPage()
    await screen.findByText('Cuon sach rat hay, dang doc.')

    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn bài viết' }))
    fireEvent.click(await screen.findByText('Xóa bài viết'))

    await waitFor(() => {
      expect(communityService.deletePost).toHaveBeenCalledWith(1)
    })
    await waitFor(() => {
      expect(screen.queryByText('Cuon sach rat hay, dang doc.')).toBeNull()
    })
    expect(screen.getByText('Đã xóa bài viết khỏi cộng đồng.')).toBeTruthy()
  })

  it('luong 6: mo ho so thanh vien tu Top 3 -> getMemberProfile + getPosts theo authorId, banner ho so, quay lai bang tin', async () => {
    const otherPost = { ...post, id: 7, userId: 'm1', content: 'Bai cua Thanh vien B', author: { ...post.author, id: 'm1' } }
    communityService.getPosts.mockImplementation((params) => Promise.resolve(
      params?.authorId ? { posts: [otherPost], total: 1, page: 1 } : { posts: [post], total: 1, page: 1 },
    ))
    renderPage()
    await screen.findByText('Cuon sach rat hay, dang doc.')

    fireEvent.click(screen.getByRole('button', { name: /Thanh vien B/ }))

    expect(await screen.findByText('Quay lại bảng tin')).toBeTruthy()
    await waitFor(() => {
      expect(communityService.getMemberProfile).toHaveBeenCalledWith('m1')
    })
    await waitFor(() => {
      expect(communityService.getPosts).toHaveBeenCalledWith(expect.objectContaining({ authorId: 'm1' }))
    })
    expect(screen.getByText('@b')).toBeTruthy()
    expect(screen.getByText('5 bài viết')).toBeTruthy()
    expect(screen.getByText('9 tim')).toBeTruthy()
    expect(await screen.findByText('Bai cua Thanh vien B')).toBeTruthy()
    expect(screen.queryByText('Cuon sach rat hay, dang doc.')).toBeNull()
    expect(screen.queryByText('Chia sẻ cảm nhận đọc sách, trích dẫn hoặc hình ảnh...')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Đăng bài mới' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại bảng tin' }))
    await waitFor(() => {
      expect(communityService.getPosts).toHaveBeenCalledWith(expect.objectContaining({ authorId: '' }))
    })
    expect(screen.queryByText('Quay lại bảng tin')).toBeNull()
    expect(await screen.findByText('Cuon sach rat hay, dang doc.')).toBeTruthy()
  })

  it('luong 6b: bam ten tac gia tren the bai viet mo chinh ho so nguoi dung dang nhap va hien nut dang bai moi', async () => {
    renderPage()
    await screen.findByText('Cuon sach rat hay, dang doc.')

    fireEvent.click(screen.getByRole('button', { name: /Phuc Tien/ }))

    expect(await screen.findByText('Quay lại bảng tin')).toBeTruthy()
    await waitFor(() => {
      expect(communityService.getMemberProfile).toHaveBeenCalledWith('user-1')
    })
    expect(screen.getByRole('button', { name: 'Đăng bài mới' })).toBeTruthy()
  })
})
