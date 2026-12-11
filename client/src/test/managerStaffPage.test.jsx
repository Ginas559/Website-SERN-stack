import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ManagerStaffPage from '../components/ManagerStaffPage'
import userService from '../services/userService'

vi.mock('../services/userService', () => ({
  default: { getManagerStaff: vi.fn() },
}))

afterEach(() => {
  cleanup()
})

const staffResponse = {
  branch: { id: 4, name: 'Chi nhánh Củ Chi', code: 'CN02' },
  users: [
    {
      id: 'employee-1',
      username: 'staff_employee',
      full_name: 'Employee One',
      email: 'employee@example.com',
      phone_number: '0900000000',
      role: 'Employee',
      isVerified: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'shipper-1',
      username: 'staff_shipper',
      full_name: 'Shipper One',
      email: 'shipper@example.com',
      phone_number: '0900000001',
      role: 'Shipper',
      isVerified: false,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
  ],
  total: 2,
  page: 1,
  limit: 10,
  totalPages: 1,
}

beforeEach(() => {
  vi.clearAllMocks()
  userService.getManagerStaff.mockResolvedValue(staffResponse)
})

describe('ManagerStaffPage', () => {
  it('loads the manager-scoped endpoint without sending branchId and renders staff status', async () => {
    render(<ManagerStaffPage />)

    expect(await screen.findByText('Employee One')).toBeInTheDocument()
    expect(screen.getByText('Shipper One')).toBeInTheDocument()
    expect(screen.getByText('Đã xác minh')).toBeInTheDocument()
    expect(screen.getByText('Chờ xác minh')).toBeInTheDocument()
    await waitFor(() => {
      expect(userService.getManagerStaff).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        search: '',
      })
    })
    expect(screen.queryByRole('button', { name: /tạo|sửa|xóa|chuyển/i })).not.toBeInTheDocument()
  })

  it('debounces search and sends the current page and search term', async () => {
    const user = userEvent.setup()
    render(<ManagerStaffPage />)
    await screen.findByText('Employee One')

    await user.type(screen.getByRole('searchbox', { name: 'Tìm nhân viên' }), 'Nguyen')
    expect(userService.getManagerStaff).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(userService.getManagerStaff).toHaveBeenNthCalledWith(2, {
        page: 1,
        limit: 10,
        search: 'Nguyen',
      })
    }, { timeout: 1500 })
  })

  it('uses server-side pagination', async () => {
    const user = userEvent.setup()
    userService.getManagerStaff
      .mockResolvedValueOnce({ ...staffResponse, total: 12, totalPages: 2 })
      .mockResolvedValueOnce({ ...staffResponse, page: 2, total: 12, totalPages: 2 })
    render(<ManagerStaffPage />)

    await screen.findByText('Employee One')
    await user.click(screen.getByRole('button', { name: 'Trang sau' }))

    await waitFor(() => {
      expect(userService.getManagerStaff).toHaveBeenNthCalledWith(2, {
        page: 2,
        limit: 10,
        search: '',
      })
    })
    expect(await screen.findByText('Trang 2 / 2')).toBeInTheDocument()
  })

  it('moves to the last valid page and fetches its staff after the last page shrinks', async () => {
    const user = userEvent.setup()
    const lastPageStaff = {
      ...staffResponse,
      users: [{ ...staffResponse.users[0], id: 'remaining', full_name: 'Remaining Employee' }],
      total: 1,
      page: 1,
      totalPages: 1,
    }
    userService.getManagerStaff
      .mockResolvedValueOnce({ ...staffResponse, total: 12, totalPages: 2 })
      .mockResolvedValueOnce({
        ...staffResponse,
        users: [],
        total: 1,
        page: 2,
        totalPages: 1,
      })
      .mockResolvedValueOnce(lastPageStaff)

    render(<ManagerStaffPage />)
    await screen.findByText('Employee One')
    await user.click(screen.getByRole('button', { name: 'Trang sau' }))

    await waitFor(() => {
      expect(userService.getManagerStaff).toHaveBeenNthCalledWith(2, {
        page: 2,
        limit: 10,
        search: '',
      })
      expect(userService.getManagerStaff).toHaveBeenNthCalledWith(3, {
        page: 1,
        limit: 10,
        search: '',
      })
    })
    expect(await screen.findByText('Remaining Employee')).toBeInTheDocument()
    expect(screen.getByText('Trang 1 / 1')).toBeInTheDocument()
  })

  it('shows loading, error, retry, and empty states', async () => {
    const user = userEvent.setup()
    let resolveInitialRequest
    userService.getManagerStaff
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveInitialRequest = resolve
      }))
      .mockRejectedValueOnce(new Error('Không thể tải dữ liệu.'))
      .mockResolvedValueOnce({ users: [], total: 0, page: 1, limit: 10, totalPages: 0 })

    render(<ManagerStaffPage />)
    expect(screen.getByText('Đang tải danh sách nhân viên...')).toBeInTheDocument()
    await act(async () => {
      resolveInitialRequest(staffResponse)
    })
    expect(await screen.findByText('Employee One')).toBeInTheDocument()

    await user.type(screen.getByRole('searchbox', { name: 'Tìm nhân viên' }), 'none')
    await waitFor(() => expect(userService.getManagerStaff).toHaveBeenCalledTimes(2), { timeout: 1500 })
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải dữ liệu.')

    await user.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText('Không tìm thấy nhân viên phù hợp.')).toBeInTheDocument()
    expect(screen.getByText('Trang 1 / 1')).toBeInTheDocument()
  })

  it('does not allow an older search response to replace the latest results', async () => {
    const user = userEvent.setup()
    let resolveInitialRequest
    let resolveOldSearch
    const latestResponse = {
      ...staffResponse,
      users: [{ ...staffResponse.users[0], id: 'latest', full_name: 'Latest Result' }],
    }
    const oldResponse = {
      ...staffResponse,
      users: [{ ...staffResponse.users[0], id: 'old', full_name: 'Old Result' }],
    }
    userService.getManagerStaff
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveInitialRequest = resolve
      }))
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveOldSearch = resolve
      }))
      .mockResolvedValueOnce(latestResponse)

    render(<ManagerStaffPage />)
    await act(async () => {
      resolveInitialRequest(staffResponse)
    })
    await screen.findByText('Employee One')

    const searchInput = screen.getByRole('searchbox', { name: 'Tìm nhân viên' })
    await user.type(searchInput, 'old')
    await waitFor(() => expect(userService.getManagerStaff).toHaveBeenCalledTimes(2), { timeout: 1500 })
    await user.clear(searchInput)
    await user.type(searchInput, 'latest')
    await waitFor(() => expect(userService.getManagerStaff).toHaveBeenCalledTimes(3), { timeout: 1500 })

    expect(await screen.findByText('Latest Result')).toBeInTheDocument()
    await act(async () => {
      resolveOldSearch(oldResponse)
    })
    expect(screen.queryByText('Old Result')).not.toBeInTheDocument()
    expect(screen.getByText('Latest Result')).toBeInTheDocument()
  })

  it('names the manager branch from the response and falls back when it is missing', async () => {
    render(<ManagerStaffPage />)
    expect(await screen.findByText(/thuộc phạm vi Chi nhánh Củ Chi \(CN02\)\./)).toBeInTheDocument()

    cleanup()
    const withoutBranch = { ...staffResponse }
    delete withoutBranch.branch
    userService.getManagerStaff.mockResolvedValue(withoutBranch)
    render(<ManagerStaffPage />)
    expect(await screen.findByText(/thuộc phạm vi chi nhánh của bạn\./)).toBeInTheDocument()
  })
})
