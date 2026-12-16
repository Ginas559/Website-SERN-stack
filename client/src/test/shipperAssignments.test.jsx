import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

vi.mock('leaflet', () => ({
  default: {
    map: vi.fn(),
    tileLayer: vi.fn(),
    marker: vi.fn(),
    divIcon: vi.fn(),
    latLngBounds: vi.fn(),
    geoJSON: vi.fn(),
  },
}))

import ShipperAssignments from '../components/ShipperAssignments'
import shipperService from '../services/shipperService'

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ShipperAssignments UI Flow', () => {
  it('TC-FE-SHIPPER-01: tải danh sách đơn phân công, hiển thị tổng quan và lọc theo trạng thái', async () => {
    const getSpy = vi.spyOn(shipperService, 'getAssignments').mockResolvedValue({
      data: {
        assignments: [
          {
            id: 'asg-1',
            orderId: 'ORD-HCM-01',
            status: 'ASSIGNED',
            isActive: true,
            assignedAt: '2026-12-15T09:00:00.000Z',
            order: {
              branchName: 'Chi nhánh Thủ Đức',
              branchCode: 'CN-TD',
              branchAddress: '1 Võ Văn Ngân, Thủ Đức',
              total: 185000,
              paymentMethod: 'COD',
              shippingInfo: {
                receiverName: 'Nguyễn Văn Ship',
                phone: '0901234567',
                address: '1 Võ Văn Ngân, Thủ Đức, TP.HCM',
              },
            },
          },
          {
            id: 'asg-2',
            orderId: 'ORD-HCM-02',
            status: 'ACCEPTED',
            isActive: true,
            assignedAt: '2026-12-15T08:00:00.000Z',
            order: {
              branchName: 'Chi nhánh Quận 1',
              branchCode: 'CN-Q1',
              branchAddress: '10 Nguyễn Huệ, Quận 1',
              total: 240000,
              paymentMethod: 'VNPAY',
              shippingInfo: {
                receiverName: 'Lê Thị Giao',
                phone: '0912345678',
                address: '10 Nguyễn Huệ, Quận 1, TP.HCM',
              },
            },
          },
        ],
        totalPages: 1,
      },
    })

    render(<ShipperAssignments />)

    expect(await screen.findByText(/Nguyễn Văn Ship/i)).toBeInTheDocument()
    expect(screen.getByText(/Lê Thị Giao/i)).toBeInTheDocument()

    // Bấm bộ lọc "Đang giao"
    const filterButtons = screen.getAllByRole('button', { name: 'Đang giao' })
    fireEvent.click(filterButtons[0])

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'ACCEPTED', page: 1 }))
    })
  })

  it('TC-FE-SHIPPER-02: xác nhận nhận đơn ASSIGNED gọi shipperService.acceptAssignment', async () => {
    vi.spyOn(shipperService, 'getAssignments').mockResolvedValue({
      data: {
        assignments: [
          {
            id: 'asg-accept-1',
            orderId: 'ORD-HCM-99',
            status: 'ASSIGNED',
            isActive: true,
            assignedAt: '2026-12-15T09:00:00.000Z',
            order: {
              branchName: 'Chi nhánh Thủ Đức',
              total: 150000,
              paymentMethod: 'COD',
              shippingInfo: {
                receiverName: 'Trần Văn Nhận',
                phone: '0909888777',
                address: '20 Kha Vạn Cân, Thủ Đức, TP.HCM',
              },
            },
          },
        ],
        totalPages: 1,
      },
    })
    const acceptSpy = vi.spyOn(shipperService, 'acceptAssignment').mockResolvedValue({ status: 'ACCEPTED' })

    render(<ShipperAssignments />)

    expect(await screen.findByText(/Trần Văn Nhận/i)).toBeInTheDocument()

    const acceptBtn = screen.getByRole('button', { name: /Nhận đơn/i })
    fireEvent.click(acceptBtn)

    const confirmBtn = await screen.findByRole('button', { name: /Xác nhận/i })
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith('asg-accept-1')
    })
  })
})
