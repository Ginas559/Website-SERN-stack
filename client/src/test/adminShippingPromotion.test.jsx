import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminPromotionModal from '../components/AdminPromotionModal'

afterEach(() => cleanup())

describe('Admin shipping promotion configuration', () => {
  it('creates an explicit fixed-amount shipping voucher', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue({})
    render(<AdminPromotionModal isOpen onSave={onSave} onClose={vi.fn()} />)

    await user.type(screen.getByPlaceholderText('VD: BOOK10, FREESHIP'), 'SHIP15')
    await user.selectOptions(screen.getByLabelText(/Áp dụng cho/), 'SHIPPING')
    await user.type(screen.getByPlaceholderText('VD: 15000'), '15000')
    await user.type(screen.getByPlaceholderText('VD: 100000'), '50000')
    await user.click(screen.getByRole('button', { name: 'Thêm mới' }))

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      code: 'SHIP15',
      promotion_scope: 'SHIPPING',
      discount_type: 'FIXED',
      value: 15000,
      minimumOrderValue: 50000,
    }), null)
  })
})
