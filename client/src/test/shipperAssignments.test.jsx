import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

vi.mock('leaflet', () => {
  const chainable = () => {
    const obj = {
      addTo: vi.fn(() => obj),
      bindPopup: vi.fn(() => obj),
      openPopup: vi.fn(() => obj),
      on: vi.fn(),
      off: vi.fn(),
    }
    return obj
  }
  const mapInstance = () => {
    const map = {
      setView: vi.fn(() => map),
      fitBounds: vi.fn(() => map),
      invalidateSize: vi.fn(),
      remove: vi.fn(),
    }
    return map
  }
  return {
    default: {
      map: vi.fn(() => mapInstance()),
      tileLayer: vi.fn(() => chainable()),
      marker: vi.fn(() => chainable()),
      circleMarker: vi.fn(() => chainable()),
      divIcon: vi.fn(),
      latLngBounds: vi.fn(),
      featureGroup: vi.fn(() => ({ getBounds: vi.fn(() => ({})) })),
      geoJSON: vi.fn(() => {
        const layer = chainable()
        layer.getBounds = vi.fn(() => ({}))
        return layer
      }),
    },
  }
})

import ShipperAssignments from '../components/ShipperAssignments'
import shipperService from '../services/shipperService'

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ShipperAssignments UI Flow', () => {
  function acceptedAssignment(overrides = {}) {
    return {
      id: 'asg-pod-1',
      orderId: 'ORD-POD-01',
      status: 'ACCEPTED',
      isActive: true,
      assignedAt: '2026-12-15T09:00:00.000Z',
      order: {
        branchName: 'Chi nhánh Thủ Đức',
        branchCode: 'CN-TD',
        branchAddress: '1 Võ Văn Ngân, Thủ Đức',
        total: 185000,
        paymentMethod: 'VNPAY',
        shippingInfo: {
          receiverName: 'Nguyễn Văn POD',
          phone: '0901234567',
          address: '1 Võ Văn Ngân, Thủ Đức, TP.HCM',
        },
      },
      ...overrides,
    }
  }

  function mockAcceptedAssignment(assignment = acceptedAssignment()) {
    return vi.spyOn(shipperService, 'getAssignments').mockResolvedValue({
      data: { assignments: [assignment], totalPages: 1 },
    })
  }

  it('TC-FE-POD-SHIPPER-01: disables completion until a proof image is uploaded', async () => {
    mockAcceptedAssignment()
    render(<ShipperAssignments />)

    await screen.findByText(/Nguyễn Văn POD/i)
    fireEvent.click(screen.getByRole('button', { name: /Hoàn tất giao hàng/i }))

    expect(screen.getByRole('button', { name: 'Đã giao thành công' })).toBeDisabled()
    expect(screen.getByText(/Chọn ảnh minh chứng \(JPEG, PNG, WebP/i)).toBeInTheDocument()
  })

  it('TC-FE-POD-SHIPPER-02: keeps completion disabled and reports upload errors', async () => {
    mockAcceptedAssignment()
    vi.spyOn(shipperService, 'uploadDeliveryProof').mockRejectedValue(new Error('Ảnh không hợp lệ'))
    render(<ShipperAssignments />)

    await screen.findByText(/Nguyễn Văn POD/i)
    fireEvent.click(screen.getByRole('button', { name: /Hoàn tất giao hàng/i }))
    fireEvent.change(screen.getByLabelText('Chọn ảnh minh chứng giao hàng'), {
      target: { files: [new File(['image'], 'proof.png', { type: 'image/png' })] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Ảnh không hợp lệ')
    expect(screen.getByRole('button', { name: 'Đã giao thành công' })).toBeDisabled()
  })

  it('TC-FE-POD-SHIPPER-03: previews a successful upload and completes the assignment', async () => {
    mockAcceptedAssignment()
    vi.spyOn(shipperService, 'uploadDeliveryProof').mockResolvedValue({
      data: { deliveryProofImage: 'https://cdn.example/proof.jpg' },
    })
    const completeSpy = vi.spyOn(shipperService, 'completeAssignment').mockResolvedValue({})
    render(<ShipperAssignments />)

    await screen.findByText(/Nguyễn Văn POD/i)
    fireEvent.click(screen.getByRole('button', { name: /Hoàn tất giao hàng/i }))
    fireEvent.change(screen.getByLabelText('Chọn ảnh minh chứng giao hàng'), {
      target: { files: [new File(['image'], 'proof.png', { type: 'image/png' })] },
    })

    expect(await screen.findByRole('img', { name: 'Ảnh minh chứng đã tải lên' })).toHaveAttribute('src', 'https://cdn.example/proof.jpg')
    expect(screen.getByRole('button', { name: 'Đã giao thành công' })).toBeEnabled()
    expect(screen.queryByLabelText('Chọn ảnh minh chứng giao hàng')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /xóa|thay thế/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Đã giao thành công' }))
    await waitFor(() => expect(completeSpy).toHaveBeenCalledWith('asg-pod-1', '', false))
  })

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

  it('TC-FE-SHIPPER-03: hiển thị thẻ chi nhánh trực thuộc ngay cả khi chưa có đơn nào', async () => {
    vi.spyOn(shipperService, 'getAssignments').mockResolvedValue({
      data: {
        assignments: [],
        totalPages: 1,
        branch: {
          id: 2,
          code: 'CN02',
          name: 'Chi nhánh Củ Chi',
          address: '300 Quốc lộ 22, Thị trấn Củ Chi',
          phone: '0900000002',
        },
      },
    })

    render(<ShipperAssignments />)

    expect(await screen.findByText('Chi nhánh Củ Chi (CN02)')).toBeInTheDocument()
    expect(screen.getByText('300 Quốc lộ 22, Thị trấn Củ Chi')).toBeInTheDocument()
    expect(screen.getByText('0900000002')).toBeInTheDocument()
    expect(screen.getByText('Chưa có đơn phù hợp.')).toBeInTheDocument()
  })

  it('TC-FE-SHIPPER-04: bản đồ xuất phát từ chi nhánh Củ Chi, không còn "BookStore HCMUTE", có link Google Maps', async () => {
    window.HTMLElement.prototype.scrollIntoView = window.HTMLElement.prototype.scrollIntoView || vi.fn()
    window.ResizeObserver = window.ResizeObserver || class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    const fetchMock = vi.fn(async (url) => {
      const target = String(url)
      if (target.includes('nominatim.openstreetmap.org')) {
        if (target.includes(encodeURIComponent('Củ Chi')) || target.toLowerCase().includes('cu%20chi')) {
          return { ok: true, json: async () => [{ lat: '11.0067', lon: '106.4932', display_name: 'Thị trấn Củ Chi, TP.HCM' }] }
        }
        return { ok: true, json: async () => [{ lat: '10.7769', lon: '106.7009', display_name: '123 Lê Lợi, Quận 1, TP.HCM' }] }
      }
      if (target.includes('router.project-osrm.org')) {
        return { ok: true, json: async () => ({ routes: [{ distance: 35000, duration: 1800, geometry: { type: 'LineString', coordinates: [] } }] }) }
      }
      throw new Error(`Unexpected fetch: ${target}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    vi.spyOn(shipperService, 'getAssignments').mockResolvedValue({
      data: {
        assignments: [
          {
            id: 'asg-map-1',
            orderId: 'ORD-HCM-77',
            status: 'ASSIGNED',
            isActive: true,
            assignedAt: '2026-12-15T09:00:00.000Z',
            order: {
              branchName: 'Chi nhánh Củ Chi',
              branchCode: 'CN02',
              branchAddress: '300 Quốc lộ 22, Thị trấn Củ Chi',
              branchPhone: '0900000002',
              total: 120000,
              paymentMethod: 'COD',
              shippingInfo: {
                receiverName: 'Phạm Văn Nhận',
                phone: '0977000111',
                address: '123 Lê Lợi, Quận 1, TP.HCM',
                distanceKm: 12,
              },
            },
          },
        ],
        totalPages: 1,
        branch: { id: 2, code: 'CN02', name: 'Chi nhánh Củ Chi', address: '300 Quốc lộ 22, Thị trấn Củ Chi', phone: '0900000002' },
      },
    })

    render(<ShipperAssignments />)
    expect(await screen.findByText(/Phạm Văn Nhận/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Xem bản đồ/i }))

    const originStat = document.querySelector('.shipper-route-stat.origin')
    expect(originStat).not.toBeNull()
    expect(originStat.textContent).toContain('Xuất phát')
    await waitFor(() => expect(originStat.textContent).toContain('Chi nhánh Củ Chi (CN02)'))
    expect(originStat.textContent).not.toContain('BookStore HCMUTE')
    expect(document.body.textContent).not.toContain('BookStore HCMUTE')

    // OSRM phải xuất phát từ toạ độ Huyện Củ Chi (11.0067, 106.4932) chứ không phải Shop Thủ Đức
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const osrmUrl = fetchMock.mock.calls.map((call) => String(call[0])).find((url) => url.includes('router.project-osrm.org'))
    expect(osrmUrl).toContain('106.4932,11.0067;')
    expect(osrmUrl).not.toContain('106.7721,10.8496;')

    // Khoảng cách thực tế từ tuyến (35.0 km) thắng giá trị billingDistanceKm cũ (12)
    const distanceStat = document.querySelectorAll('.shipper-route-stat')[1]
    await waitFor(() => expect(distanceStat.textContent).toContain('35.0 km'))

    const gmapsLink = screen.getByRole('link', { name: /Mở Google Maps/i })
    expect(gmapsLink.getAttribute('target')).toBe('_blank')
    expect(gmapsLink.getAttribute('rel')).toContain('noopener')
    expect(gmapsLink.getAttribute('href')).toContain(`origin=${encodeURIComponent('300 Quốc lộ 22, Thị trấn Củ Chi')}`)
    expect(gmapsLink.getAttribute('href')).toContain(`destination=${encodeURIComponent('123 Lê Lợi, Quận 1, TP.HCM')}`)
  })
})
