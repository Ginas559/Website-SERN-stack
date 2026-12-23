import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import DeliveryProofViewer from '../components/DeliveryProofViewer'

afterEach(() => cleanup())

describe('DeliveryProofViewer', () => {
  it('renders nothing without an image or empty state', () => {
    const { container } = render(<DeliveryProofViewer />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows a thumbnail and opens/closes the lightbox by close button, backdrop, and Escape', () => {
    render(<DeliveryProofViewer imageUrl="https://cdn.example/proof.jpg" />)

    const thumbnail = screen.getByRole('img', { name: 'Ảnh minh chứng giao hàng' })
    expect(thumbnail).toHaveAttribute('src', 'https://cdn.example/proof.jpg')
    fireEvent.click(screen.getByRole('button', { name: /Xem ảnh minh chứng/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Xem ảnh minh chứng/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng xem ảnh' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Xem ảnh minh chứng/i }))
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has no edit or delete action', () => {
    render(<DeliveryProofViewer imageUrl="https://cdn.example/proof.jpg" />)
    expect(screen.queryByRole('button', { name: /xóa|chỉnh sửa|thay thế/i })).not.toBeInTheDocument()
  })
})
