import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import GhnShipmentDetails from '../components/GhnShipmentDetails'

afterEach(() => {
  cleanup()
})

describe('GHN shipment details', () => {
  const tracking = {
    statusLabel: 'Chờ lấy hàng',
    expectedPickupTime: '2026-11-19T09:00:00+07:00',
    expectedDeliveryTime: '2026-11-23T16:59:59Z',
    weightGrams: 600,
    lengthCm: 20,
    widthCm: 15,
    heightCm: 10,
    codAmount: 171000,
    shippingFee: 49500,
    items: [{ name: 'Chủ Nghĩa Khắc Kỷ', quantity: 1 }],
  }

  it('shows GHN status, ETA, package and item information', () => {
    render(<GhnShipmentDetails data={tracking} />)

    expect(screen.getByText('Chờ lấy hàng')).toBeInTheDocument()
    expect(screen.getByText('Dự kiến lấy')).toBeInTheDocument()
    expect(screen.getByText('Dự kiến giao')).toBeInTheDocument()
    expect(screen.getByText('600 g')).toBeInTheDocument()
    expect(screen.getByText('20 × 15 × 10 cm')).toBeInTheDocument()
    expect(screen.getByText('Chủ Nghĩa Khắc Kỷ')).toBeInTheDocument()
    expect(screen.queryByText('GHN thu hộ (COD)')).not.toBeInTheDocument()
  })

  it('shows COD and freight amounts only for the Admin view', () => {
    render(<GhnShipmentDetails data={tracking} variant="admin" />)

    expect(screen.getByText('GHN thu hộ (COD)')).toBeInTheDocument()
    expect(screen.getByText('171.000 đ')).toBeInTheDocument()
    expect(screen.getByText('Cước GHN')).toBeInTheDocument()
    expect(screen.getByText('49.500 đ')).toBeInTheDocument()
  })

  it('does not invent missing pickup or delivery dates', () => {
    render(<GhnShipmentDetails data={{ statusLabel: 'Đang giao hàng' }} />)

    expect(screen.queryByText('Dự kiến lấy')).not.toBeInTheDocument()
    expect(screen.queryByText('Dự kiến giao')).not.toBeInTheDocument()
    expect(screen.getByText(/Một số mốc thời gian/)).toBeInTheDocument()
  })
})
