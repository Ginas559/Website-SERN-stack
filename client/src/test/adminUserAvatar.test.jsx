import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import AdminUserDetailModal from '../components/AdminUserDetailModal'
import AdminUserTable from '../components/AdminUserTable'

afterEach(cleanup)

function renderDetailModal(user) {
  return render(
    <AdminUserDetailModal
      isOpen
      user={user}
      onClose={() => {}}
    />
  )
}

describe('Admin user avatars', () => {
  it('renders the user image and preserves its alt text and size', () => {
    renderDetailModal({
      id: 'user-1',
      username: 'alice',
      full_name: 'Alice Author',
      role: 'Customer',
      avatar: '/alice.png',
    })

    const avatar = screen.getByRole('img', { name: 'alice' })
    expect(avatar).toHaveAttribute('src', '/alice.png')
    expect(avatar).toHaveClass('admin-user-avatar-large')
    expect(avatar.style.getPropertyValue('--shared-avatar-size')).toBe('60px')
  })

  it('shows initials when the user has no avatar URL', () => {
    renderDetailModal({
      id: 'user-1',
      username: 'alice',
      full_name: 'Alice Author',
      role: 'Customer',
      avatar: null,
    })

    const avatar = screen.getByRole('img', { name: 'alice' })
    expect(avatar).toHaveTextContent('A')
    expect(avatar).toHaveClass('shared-avatar-fallback', 'admin-user-avatar-large')
  })

  it('replaces a failed user image with initials', () => {
    renderDetailModal({
      id: 'user-1',
      username: 'alice',
      full_name: 'Alice Author',
      role: 'Customer',
      avatar: '/broken.png',
    })

    fireEvent.error(screen.getByRole('img', { name: 'alice' }))

    const avatar = screen.getByRole('img', { name: 'alice' })
    expect(avatar).toHaveTextContent('A')
    expect(avatar).toHaveClass('shared-avatar-fallback', 'admin-user-avatar-large')
  })

  it('keeps the user table monogram and size without rendering avatar URLs', () => {
    const { container } = render(
      <AdminUserTable
        users={[
          { id: 'named', full_name: 'Monogram User', role: 'Customer', avatar: '/ignored.png' },
          { id: 'unnamed', role: 'Customer', avatar: '/also-ignored.png' },
        ]}
      />
    )

    const namedRow = screen.getByText('Monogram User').closest('tr')
    const unnamedRow = screen.getByText('Chưa đặt tên').closest('tr')
    const namedAvatar = namedRow.querySelector('.admin-user-avatar-small')
    const unnamedAvatar = unnamedRow.querySelector('.admin-user-avatar-small')

    expect(namedAvatar).toHaveTextContent('M')
    expect(namedAvatar.style.getPropertyValue('--shared-avatar-size')).toBe('38px')
    expect(unnamedAvatar).toHaveTextContent('U')
    expect(container.querySelector('img[src="/ignored.png"], img[src="/also-ignored.png"]')).toBeNull()
  })
})
