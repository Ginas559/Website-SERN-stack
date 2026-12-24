import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import BookReviews from '../components/BookReviews'
import reviewService from '../services/reviewService'

vi.mock('../services/reviewService', () => ({
  default: {
    getBookReviews: vi.fn(),
    createReview: vi.fn(),
    updateReview: vi.fn(),
    deleteReview: vi.fn(),
  },
}))

const reviewData = [
  {
    id: 1,
    user_full_name: 'Alice Author',
    user_avatar: '/alice-primary.png',
    avatar: '/alice-legacy.png',
    value: 'Review text remains visible.',
    rate: 5,
    createdAt: '2026-12-17T10:00:00.000Z',
    replies: [
      {
        id: 2,
        user_full_name: 'Bob Reply',
        user_avatar: '',
        avatar: '/bob-reply.png',
        value: 'Reply text remains visible.',
        createdAt: '2026-12-17T11:00:00.000Z',
      },
    ],
  },
  {
    id: 3,
    user_full_name: 'No Photo',
    user_avatar: null,
    avatar: null,
    value: 'Review without an avatar.',
    rate: 4,
    createdAt: '2026-12-17T12:00:00.000Z',
    replies: [
      {
        id: 4,
        user_full_name: 'No Photo Reply',
        user_avatar: null,
        avatar: null,
        value: 'Reply without an avatar.',
        createdAt: '2026-12-17T13:00:00.000Z',
      },
    ],
  },
]

function renderBookReviews() {
  return render(<BookReviews bookId={101} currentUser={null} />)
}

beforeEach(() => {
  localStorage.clear()
  reviewService.getBookReviews.mockResolvedValue({
    comments: reviewData,
    page: 1,
    totalPages: 1,
    summary: { averageRate: 4.5, totalReviews: 2, totalDiscussions: 0 },
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

describe('BookReviews shared avatars', () => {
  it('preserves comment/reply URLs, initials, dimensions, names, and content', async () => {
    const { container } = renderBookReviews()

    expect(await screen.findByText('Review text remains visible.')).toBeInTheDocument()
    expect(screen.getByText('Reply text remains visible.')).toBeInTheDocument()
    expect(screen.getByText('Review without an avatar.')).toBeInTheDocument()
    expect(screen.getByText('Reply without an avatar.')).toBeInTheDocument()

    const commentAvatar = container.querySelector('img[src="/alice-primary.png"]')
    const replyAvatar = container.querySelector('img[src="/bob-reply.png"]')
    expect(commentAvatar).toHaveAttribute('alt', 'Alice Author')
    expect(commentAvatar.style.getPropertyValue('--shared-avatar-size')).toBe('40px')
    expect(commentAvatar).toHaveClass('author-avatar')
    expect(replyAvatar).toHaveAttribute('alt', 'Bob Reply')
    expect(replyAvatar.style.getPropertyValue('--shared-avatar-size')).toBe('30px')
    expect(replyAvatar).toHaveClass('author-avatar', 'reply-avatar')
    expect(container.querySelector('img[src="/alice-legacy.png"]')).toBeNull()
    const commentFallback = container.querySelector('.author-avatar.shared-avatar-fallback')
    const replyFallback = container.querySelector('.reply-avatar.shared-avatar-fallback')
    expect(commentFallback).toHaveTextContent('N')
    expect(replyFallback).toHaveTextContent('N')
  })

  it('replaces failed comment and reply images with initials without hiding their content', async () => {
    const { container } = renderBookReviews()

    await screen.findByText('Review text remains visible.')
    fireEvent.error(container.querySelector('img[src="/alice-primary.png"]'))
    fireEvent.error(container.querySelector('img[src="/bob-reply.png"]'))

    expect(container.querySelector('img[src="/alice-primary.png"]')).toBeNull()
    expect(container.querySelector('img[src="/bob-reply.png"]')).toBeNull()
    expect(container.querySelector('.author-avatar.shared-avatar-fallback')).toHaveTextContent('A')
    expect(container.querySelector('.reply-avatar.shared-avatar-fallback')).toHaveTextContent('B')
    expect(screen.getByText('Review text remains visible.')).toBeInTheDocument()
    expect(screen.getByText('Reply text remains visible.')).toBeInTheDocument()
  })
})
