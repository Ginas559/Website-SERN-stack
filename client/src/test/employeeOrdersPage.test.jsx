import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import EmployeeOrdersPage from '../components/EmployeeOrdersPage'
import orderService from '../services/orderService'

vi.mock('../services/orderService', () => ({
  default: {
    getEmployeeOrders: vi.fn(),
    getEmployeeOrderDetails: vi.fn(),
    updateEmployeeOrderStatus: vi.fn(),
  },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('EmployeeOrdersPage', () => {
  it('blocks paid VNPAY cancellation in the employee UI', async () => {
    const user = userEvent.setup()
    const order = {
      id: 'paid-vnpay', status: 1, total: 25000, payment_method: 'VNPAY',
      recipientName: 'Customer', shippingAddress: 'Branch delivery address',
      items: [{ order_id: 'paid-vnpay', book_id: 7, book_title: 'Book', quantity: 1, total: 25000 }],
    }
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })

    render(<EmployeeOrdersPage />)
    await screen.findByText('paid-vnpay')
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    expect(await screen.findByText('Branch delivery address')).toBeInTheDocument()
    const statusSelect = screen.getByLabelText('Cập nhật trạng thái')
    expect(within(statusSelect).getByRole('option', { name: 'Đã xác nhận' })).toBeInTheDocument()
    expect(within(statusSelect).queryByRole('option', { name: 'Đã hủy' })).not.toBeInTheDocument()
    expect(orderService.updateEmployeeOrderStatus).not.toHaveBeenCalled()
  })

  it('loads branch orders and submits status without a client branch identifier', async () => {
    const user = userEvent.setup()
    const order = {
      id: 'order-1', status: 0, total: 25000, payment_method: 'COD',
      branchInfo: { id: 8, code: 'HCM-08', name: 'Chi nhánh 8', address: '8 Lê Lợi', provenance: 'HISTORICAL' },
      recipientName: 'Customer', shippingAddress: 'Customer delivery address',
      items: [{ order_id: 'order-1', book_id: 7, book_title: 'Book', quantity: 1, total: 25000 }],
    }
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })
    orderService.updateEmployeeOrderStatus.mockResolvedValue({ data: { ...order, status: 1 } })

    render(<EmployeeOrdersPage />)
    expect(await screen.findByText('order-1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    expect(await screen.findByText('Customer delivery address')).toBeInTheDocument()
    expect(screen.getByText(/Chi nhánh 8 \(HCM-08\).*8 Lê Lợi/)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Cập nhật trạng thái'), '1')
    await user.click(screen.getByRole('button', { name: 'Cập nhật' }))

    await waitFor(() => expect(orderService.updateEmployeeOrderStatus).toHaveBeenCalledWith('order-1', {
      status: 1,
      currentStatus: 0,
    }))
    expect(JSON.stringify(orderService.updateEmployeeOrderStatus.mock.calls)).not.toContain('branchId')
  })

  const baseOrder = (overrides) => ({
    id: 'order-1', status: 0, total: 25000, payment_method: 'COD',
    recipientName: 'Customer', shippingAddress: 'Customer delivery address',
    items: [{ order_id: 'order-1', book_id: 7, book_title: 'Book', quantity: 1, total: 25000 }],
    ...overrides,
  })

  it('opens the order detail dialog and closes it via Đóng or Escape', async () => {
    const user = userEvent.setup()
    const order = baseOrder()
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })

    render(<EmployeeOrdersPage />)
    await screen.findByText('order-1')
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    expect(await screen.findByRole('dialog', { name: 'Chi tiết đơn hàng' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đóng' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('confirms a pending COD order through the one-click action without a branch identifier', async () => {
    const user = userEvent.setup()
    const order = baseOrder()
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })
    orderService.updateEmployeeOrderStatus.mockResolvedValue({ data: { ...order, status: 1 } })

    render(<EmployeeOrdersPage />)
    await screen.findByText('order-1')
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    await screen.findByText('Customer delivery address')

    expect(screen.getByRole('button', { name: 'Xác nhận đơn' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hủy đơn' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Xác nhận đơn' }))

    await waitFor(() => expect(orderService.updateEmployeeOrderStatus).toHaveBeenCalledWith('order-1', {
      status: 1,
      currentStatus: 0,
    }))
    expect(JSON.stringify(orderService.updateEmployeeOrderStatus.mock.calls)).not.toContain('branchId')
  })

  it('hides the cancel quick action for a paid VNPAY order and offers the delivery handoff', async () => {
    const user = userEvent.setup()
    const order = baseOrder({ status: 1, payment_method: 'VNPAY' })
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })

    render(<EmployeeOrdersPage />)
    await screen.findByText('order-1')
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    await screen.findByText('Customer delivery address')

    expect(screen.getByRole('button', { name: 'Bắt đầu giao hàng' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hủy đơn' })).not.toBeInTheDocument()
    expect(orderService.updateEmployeeOrderStatus).not.toHaveBeenCalled()
  })

  it('offers only the completion action for a delivering order', async () => {
    const user = userEvent.setup()
    const order = baseOrder({ status: 2 })
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [order], totalPages: 1 } })
    orderService.getEmployeeOrderDetails.mockResolvedValue({ data: order })

    render(<EmployeeOrdersPage />)
    await screen.findByText('order-1')
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }))
    await screen.findByText('Customer delivery address')

    expect(screen.getByRole('button', { name: 'Hoàn thành đơn' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xác nhận đơn' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Bắt đầu giao hàng' })).not.toBeInTheDocument()
  })

  it('applies status pills, refreshes the list, and routes the chat button', async () => {
    const navigateTo = vi.fn()
    const user = userEvent.setup()
    orderService.getEmployeeOrders.mockResolvedValue({ data: { orders: [baseOrder()], totalPages: 1 } })

    render(<EmployeeOrdersPage navigateTo={navigateTo} />)
    await screen.findByText('order-1')
    expect(orderService.getEmployeeOrders).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Đang giao' }))
    await waitFor(() => expect(orderService.getEmployeeOrders).toHaveBeenCalledWith({
      page: 1,
      limit: 10,
      status: 2,
    }))

    await user.click(screen.getByRole('button', { name: 'Làm mới' }))
    await waitFor(() => expect(orderService.getEmployeeOrders).toHaveBeenCalledTimes(3))

    await user.click(screen.getByRole('button', { name: 'Chat tư vấn' }))
    expect(navigateTo).toHaveBeenCalledWith({ tab: 'chat' })
  })
})
