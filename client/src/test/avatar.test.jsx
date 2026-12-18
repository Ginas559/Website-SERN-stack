import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Avatar from '../components/common/avatar/Avatar'

afterEach(cleanup)

describe('Avatar', () => {
  it('renders the provided image, accessible text, and size', () => {
    render(<Avatar src="/ada.png" name="Ada" alt="Ada avatar" size={40} />)

    const image = screen.getByRole('img', { name: 'Ada avatar' })
    expect(image).toHaveAttribute('src', '/ada.png')
    expect(image.style.getPropertyValue('--shared-avatar-size')).toBe('40px')
  })

  it('shows the name initial when the URL is missing', () => {
    render(<Avatar name="  ada lovelace  " />)

    expect(screen.getByText('A')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows a custom fallback when the image fails to load', () => {
    render(<Avatar src="/broken.png" name="Ada" alt="Ada avatar" fallback="BookStore" />)

    fireEvent.error(screen.getByRole('img', { name: 'Ada avatar' }))

    expect(screen.getByText('BookStore')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Ada avatar' }).tagName).toBe('DIV')
  })

  it('tries a new URL after the source changes, including a previously failed URL', () => {
    const { rerender } = render(<Avatar src="/first.png" alt="Avatar" />)
    fireEvent.error(screen.getByRole('img', { name: 'Avatar' }))

    rerender(<Avatar src="/second.png" alt="Avatar" />)
    expect(screen.getByRole('img', { name: 'Avatar' })).toHaveAttribute('src', '/second.png')

    fireEvent.error(screen.getByRole('img', { name: 'Avatar' }))
    rerender(<Avatar src="/first.png" alt="Avatar" />)
    expect(screen.getByRole('img', { name: 'Avatar' })).toHaveAttribute('src', '/first.png')
  })
})
