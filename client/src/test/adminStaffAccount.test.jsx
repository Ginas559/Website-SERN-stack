import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminStaffAccountModal from '../components/AdminStaffAccountModal'
import AdminUserTable from '../components/AdminUserTable'

afterEach(() => {
  cleanup()
})

async function fillStaffForm(user, role = 'Employee') {
  await user.type(screen.getByLabelText('Họ và tên *'), 'Nguyen Van A')
  await user.type(screen.getByLabelText('Email *'), 'staff@example.com')
  await user.type(screen.getByLabelText('Số điện thoại *'), '0900000000')
  await user.type(screen.getByLabelText('CCCD *'), '012345678901')
  await user.type(screen.getByLabelText('Địa chỉ *'), 'Long An')
  await user.type(screen.getByLabelText('Mật khẩu *'), 'Password123')
  await user.selectOptions(screen.getByLabelText('Vai trò *'), role)
}

describe('AdminStaffAccountModal', () => {
  it('submits the selected staff role and clears the password after success', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue({
      status: 'pending_verification',
      message: 'OTP sent',
    })
    const onClose = vi.fn()
    const { rerender } = render(
      <AdminStaffAccountModal isOpen onClose={onClose} onSubmit={onSubmit} />
    )

    expect(screen.getByRole('option', { name: 'Shipper' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Manager' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Employee' })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(3)

    await fillStaffForm(user, 'Manager')
    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        fullName: 'Nguyen Van A',
        email: 'staff@example.com',
        phone: '0900000000',
        address: 'Long An',
        cccd: '012345678901',
        password: 'Password123',
        role: 'Manager',
      })
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(<AdminStaffAccountModal isOpen onClose={onClose} onSubmit={onSubmit} />)
    expect(screen.getByLabelText('Mật khẩu *')).toHaveValue('')
  })

  it('blocks invalid CCCD and keeps the modal open with API errors', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockRejectedValue(new Error('Email đã được sử dụng.'))
    const onClose = vi.fn()
    render(<AdminStaffAccountModal isOpen onClose={onClose} onSubmit={onSubmit} />)

    await fillStaffForm(user)
    await user.clear(screen.getByLabelText('CCCD *'))
    await user.type(screen.getByLabelText('CCCD *'), '01234567890x')
    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('CCCD phải gồm đúng 12 chữ số.')

    await user.clear(screen.getByLabelText('CCCD *'))
    await user.type(screen.getByLabelText('CCCD *'), '012345678901')
    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email đã được sử dụng.')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('disables repeated submission while the create request is pending', async () => {
    const user = userEvent.setup()
    let finishSubmit
    const onSubmit = vi.fn(() => new Promise((resolve) => {
      finishSubmit = resolve
    }))
    const onClose = vi.fn()
    render(<AdminStaffAccountModal isOpen onClose={onClose} onSubmit={onSubmit} />)

    await fillStaffForm(user)
    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))
    expect(screen.getByRole('button', { name: 'Đang tạo...' })).toBeDisabled()
    expect(onSubmit).toHaveBeenCalledTimes(1)

    finishSubmit({ status: 'pending_verification' })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('shows all supported role labels and exposes the create action in the user table', async () => {
    const user = userEvent.setup()
    const onOpenStaffCreate = vi.fn()
    const users = [
      { id: 'admin', full_name: 'Admin User', role: 'Admin' },
      { id: 'customer', full_name: 'Customer User', role: 'Customer' },
      { id: 'shipper', full_name: 'Shipper User', role: 'Shipper' },
      { id: 'manager', full_name: 'Manager User', role: 'Manager' },
      { id: 'employee', full_name: 'Employee User', role: 'Employee' },
    ]
    render(<AdminUserTable users={users} onOpenStaffCreate={onOpenStaffCreate} />)

    const expectedLabels = [
      ['Admin User', 'Quản trị viên'],
      ['Customer User', 'Khách hàng'],
      ['Shipper User', 'Shipper'],
      ['Manager User', 'Manager'],
      ['Employee User', 'Employee'],
    ]
    for (const [name, roleLabel] of expectedLabels) {
      const row = screen.getByText(name).closest('tr')
      expect(within(row).getByText(roleLabel)).toBeInTheDocument()
    }

    await user.click(screen.getByRole('button', { name: '+ Tạo tài khoản nhân viên' }))
    expect(onOpenStaffCreate).toHaveBeenCalledTimes(1)
  })
})
