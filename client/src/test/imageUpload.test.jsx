import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminBookModal from '../components/AdminBookModal'
import AdminCategoryModal from '../components/AdminCategoryModal'
import { createImageUploadRequest, validateImageFile } from '../utils/imageUpload'

const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL

afterEach(() => {
  cleanup()
  if (originalCreateObjectURL) {
    URL.createObjectURL = originalCreateObjectURL
  } else {
    delete URL.createObjectURL
  }
  if (originalRevokeObjectURL) {
    URL.revokeObjectURL = originalRevokeObjectURL
  } else {
    delete URL.revokeObjectURL
  }
})

describe('image upload helpers', () => {
  it('accepts supported image types and rejects invalid types or oversized files', () => {
    expect(validateImageFile(new File(['png'], 'cover.png', { type: 'image/png' }))).toBe('')
    expect(validateImageFile(new File(['svg'], 'cover.svg', { type: 'image/svg+xml' }))).toMatch(/JPEG, PNG hoặc WebP/)
    expect(validateImageFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }))).toMatch(/5 MB/)
  })

  it('keeps the existing payload shape inside the multipart request', () => {
    const payload = { name: 'Fiction', image: null }
    const imageFile = new File(['image'], 'cover.png', { type: 'image/png' })
    const request = createImageUploadRequest(payload, imageFile)

    expect(JSON.parse(request.data.get('payload'))).toEqual(payload)
    expect(request.data.get('imageFile')).toBe(imageFile)
    expect(request.config.headers['Content-Type']).toBe('multipart/form-data')
  })
})

describe('AdminCategoryModal image selection', () => {
  it('previews and forwards the selected file without changing the existing payload', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue({})
    URL.createObjectURL = vi.fn(() => 'blob:category-preview')
    URL.revokeObjectURL = vi.fn()
    const imageFile = new File(['image'], 'category.png', { type: 'image/png' })

    render(
      <AdminCategoryModal
        isOpen
        mode="create"
        onClose={vi.fn()}
        onSave={onSave}
      />
    )

    await user.type(document.querySelector('input[name="name"]'), 'Fiction')
    await user.upload(document.querySelector('input[name="imageFile"]'), imageFile)
    expect(await screen.findByAltText('Xem trước ảnh thể loại')).toHaveAttribute('src', 'blob:category-preview')

    await user.click(screen.getByRole('button', { name: 'Thêm thể loại' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Fiction', image: null }),
      undefined,
      imageFile
    )
  })
})

describe('AdminBookModal image selection', () => {
  it('shows an invalid image file error in the shared alert banner', async () => {
    const user = userEvent.setup()
    const invalidFile = new File(['not an image'], 'book.gif', { type: 'image/gif' })
    render(
      <AdminBookModal
        isOpen
        mode="create"
        categories={[]}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    )

    fireEvent.change(document.querySelector('input[name="imageFile"]'), {
      target: { files: [invalidFile] },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.')
  })

  it('forwards a validated file while preserving the book payload', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue({})
    URL.createObjectURL = vi.fn(() => 'blob:book-preview')
    URL.revokeObjectURL = vi.fn()
    const imageFile = new File(['image'], 'book.png', { type: 'image/png' })

    render(
      <AdminBookModal
        isOpen
        mode="create"
        categories={[]}
        onClose={vi.fn()}
        onSave={onSave}
      />
    )

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    await user.type(field('title'), 'A book')
    await user.type(field('author'), 'An author')
    await user.type(field('isbn'), '9780132350884')
    await user.type(field('publisher'), 'A publisher')
    await user.type(field('price'), '100')
    await user.upload(field('imageFile'), imageFile)
    expect(await screen.findByAltText('Xem trước ảnh bìa')).toHaveAttribute('src', 'blob:book-preview')

    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave.mock.calls[0][0]).toEqual(expect.objectContaining({ title: 'A book', image: null }))
    expect(onSave.mock.calls[0][2]).toBe(imageFile)
  })
})
