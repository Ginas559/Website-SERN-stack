import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminStaffAccountModal from '../components/AdminStaffAccountModal'
import AdminUserTable from '../components/AdminUserTable'
import branchService from '../services/branchService'

vi.mock('../services/branchService', () => ({
  default: { getAdminBranches: vi.fn() }
}))

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  vi.clearAllMocks()
  branchService.getAdminBranches.mockResolvedValue({
    status: 'success',
    data: [{ id: 1, name: 'Chi nhánh 1', is_active: 1 }],
  })
})

async function fillStaffForm(user, role = 'Employee', branchId = '1') {
  await user.type(screen.getByLabelText('Họ và tên *'), 'Nguyen Van A')
  await user.type(screen.getByLabelText('Email *'), 'staff@example.com')
  await user.type(screen.getByLabelText('Số điện thoại *'), '0900000000')
  await user.type(screen.getByLabelText('CCCD *'), '012345678901')
  await user.type(screen.getByLabelText('Địa chỉ *'), 'Long An')
  await user.type(screen.getByLabelText('Mật khẩu *'), 'Password123')
  await user.selectOptions(screen.getByLabelText('Vai trò *'), role)
  if (branchId) {
    await screen.findByRole('option', { name: 'Chi nhánh 1' })
    await user.selectOptions(screen.getByLabelText('Chi nhánh *'), branchId)
  }
}

describe('AdminStaffAccountModal', () => {
  it('prefills the Manager role and the branch it was opened from', async () => {
    const user = userEvent.setup()
    branchService.getAdminBranches.mockResolvedValue({
      status: 'success',
      data: [
        { id: 1, name: 'Chi nhánh Chính', is_active: 1 },
        { id: 3, name: 'Chi nhánh Quận 7', is_active: 0 },
      ],
    })
    const onSubmit = vi.fn().mockResolvedValue({ status: 'pending_verification' })
    render(
      <AdminStaffAccountModal
        isOpen
        onClose={vi.fn()}
        onSubmit={onSubmit}
        initialRole="Manager"
        initialBranchId={3}
        notice="Chi nhánh “Chi nhánh Quận 7” chưa có Manager đã xác minh OTP."
      />
    )

    expect(screen.getByLabelText('Vai trò *')).toHaveValue('Manager')
    expect(await screen.findByRole('option', { name: 'Chi nhánh Quận 7 (chưa hoạt động)' })).toBeInTheDocument()
    expect(screen.getByLabelText('Chi nhánh *')).toHaveValue('3')
    expect(screen.getByText('Chi nhánh “Chi nhánh Quận 7” chưa có Manager đã xác minh OTP.')).toBeInTheDocument()
    expect(screen.getByText(/Tài khoản sẽ chờ xác minh email/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Họ và tên *'), 'Manager Mới')
    await user.type(screen.getByLabelText('Email *'), 'manager@example.com')
    await user.type(screen.getByLabelText('Số điện thoại *'), '0900000001')
    await user.type(screen.getByLabelText('CCCD *'), '012345678902')
    await user.type(screen.getByLabelText('Địa chỉ *'), 'Quận 7')
    await user.type(screen.getByLabelText('Mật khẩu *'), 'Password123')
    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      role: 'Manager',
      branchId: 3,
      email: 'manager@example.com',
    })))
  })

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

    const roleSelect = screen.getByLabelText('Vai trò *')
    expect(within(roleSelect).getByRole('option', { name: 'Shipper' })).toBeInTheDocument()
    expect(within(roleSelect).getByRole('option', { name: 'Manager' })).toBeInTheDocument()
    expect(within(roleSelect).getByRole('option', { name: 'Employee' })).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: 'Chi nhánh 1' })).toBeInTheDocument()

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
        branchId: 1,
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

  it('requires an explicitly selected branch before allowing submission', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<AdminStaffAccountModal isOpen onClose={vi.fn()} onSubmit={onSubmit} />)

    await fillStaffForm(user, 'Employee', null)

    expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeDisabled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows branch loading and supports retry after a load error', async () => {
    const user = userEvent.setup()
    let resolveBranches
    branchService.getAdminBranches
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveBranches = resolve
      }))
      .mockRejectedValueOnce(new Error('Không thể kết nối dịch vụ chi nhánh.'))
    const { unmount } = render(<AdminStaffAccountModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} />)

    expect(screen.getByRole('option', { name: 'Đang tải chi nhánh...' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeDisabled()

    await act(async () => {
      resolveBranches({ status: 'success', data: [{ id: 1, name: 'Chi nhánh 1', is_active: 1 }] })
    })
    expect(await screen.findByRole('option', { name: 'Chi nhánh 1' })).toBeInTheDocument()

    unmount()
    render(<AdminStaffAccountModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối dịch vụ chi nhánh.')
    await user.click(screen.getByRole('button', { name: 'Tải lại chi nhánh' }))
    expect(await screen.findByRole('option', { name: 'Chi nhánh 1' })).toBeInTheDocument()
  })

  it('disables staff creation when the branch API returns an empty list', async () => {
    branchService.getAdminBranches.mockResolvedValueOnce({ status: 'success', data: [] })
    render(<AdminStaffAccountModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} />)

    expect(await screen.findByRole('option', { name: 'Không có chi nhánh đang hoạt động' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeDisabled()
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
