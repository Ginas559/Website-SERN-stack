import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminOrderTable from '../components/AdminOrderTable'

afterEach(() => {
  cleanup()
})

function renderOrderDetail(order) {
  render(<AdminOrderTable orders={[order]} total={1} page={1} totalPages={1} />)
}

async function openOrderDetail(order) {
  const user = userEvent.setup()
  renderOrderDetail(order)
  await user.click(screen.getByTitle('Bấm để xem chi tiết đơn hàng'))
}

const orderBase = {
  id: '64a9704a-0fad-4d24-bc2a-911094d00a3d',
  user_id: 'e248e092-f975-4722-9683-d5feb0ef65a9',
  total: 304250,
  total_quantity: 1,
  status: 4,
  payment_method: 'COD',
  createdAt: '2026-12-06T18:27:00.000Z',
  customer_name: 'Test User',
  customer_phone: '0000000000',
  customer_email: 'user@gmail.com',
  discount: 1,
  shipping_discount: 3,
  ghn_code: null,
  ghn_fee: 30000,
  ghn_info: {
    subtotal: 332500,
    shippingFee: 30000,
    customerShippingFee: 5000,
    productDiscountAmount: 33250,
    shippingDiscountAmount: 25000,
    discountValue: 58250,
    productCouponCode: 'BOOKWEB10',
    shippingCouponCode: 'FREESHIP',
    couponCode: 'BOOKWEB10',
    deliveryType: 'TEST_ONLY',
  },
  items: [{
    book_id: 94,
    title: 'Refactoring: Cải Thiện Thiết Kế Mã Nguồn Hiện Có',
    author: 'Martin Fowler',
    quantity: 1,
    total: 332500,
  }],
}

describe('Admin order detail voucher breakdown', () => {
  it('shows delivery proof when the order includes one', async () => {
    await openOrderDetail({ ...orderBase, delivery_proof_image: 'https://cdn.example/proof.jpg' })

    expect(screen.getByRole('img', { name: 'Ảnh minh chứng giao hàng' })).toHaveAttribute('src', 'https://cdn.example/proof.jpg')
  })

  it('does not show delivery proof when the order has none', async () => {
    await openOrderDetail({ ...orderBase, delivery_proof_image: null, deliveryProofImage: null })

    expect(screen.queryByRole('img', { name: 'Ảnh minh chứng giao hàng' })).not.toBeInTheDocument()
  })

  it('shows the Flash Sale and captured original/unit prices in the order snapshot', async () => {
    const saleOrder = {
      ...orderBase,
      items: [{
        book_id: 41,
        title: 'Đắc Nhân Tâm',
        quantity: 1,
        total: 67080,
        price: 67080,
        original_unit_price: 86000,
        applied_discount_percent: 22,
        promotion_type: 'FLASH_SALE',
      }],
    }
    await openOrderDetail(saleOrder)
    expect(screen.getByText('Flash Sale −22%')).toBeInTheDocument()
    expect(screen.getByText('Giá gốc: 86.000 đ')).toBeInTheDocument()
    expect(screen.getByText('Đơn giá: 67.080 đ')).toBeInTheDocument()
    expect(screen.getByText('Thành tiền: 67.080 đ')).toBeInTheDocument()
  })

  it('shows product and shipping vouchers as separate amounts', async () => {
    await openOrderDetail(orderBase)

    expect(screen.getByText('Voucher tiền hàng (BOOKWEB10):')).toBeInTheDocument()
    expect(screen.getByText('-33.250 đ')).toBeInTheDocument()
    expect(screen.getByText('Voucher phí ship (FREESHIP):')).toBeInTheDocument()
    expect(screen.getByText('-25.000 đ')).toBeInTheDocument()
    expect(screen.queryByText('Voucher giảm giá (BOOKWEB10):')).not.toBeInTheDocument()
  })

  it('keeps the combined voucher line for older orders without split amounts', async () => {
    const legacyOrder = {
      ...orderBase,
      discount: 50000,
      shipping_discount: null,
      ghn_info: {
        subtotal: 200000,
        shippingFee: 25000,
        productDiscountAmount: null,
        shippingDiscountAmount: null,
        discountValue: 50000,
        couponCode: 'OLD-CODE',
        deliveryType: 'GHN',
      },
    }
    await openOrderDetail(legacyOrder)

    const breakdown = document.querySelector('.admin-order-calc-breakdown')
    expect(within(breakdown).getByText('Voucher giảm giá (OLD-CODE):')).toBeInTheDocument()
    expect(within(breakdown).getByText('-50.000 đ')).toBeInTheDocument()
  })
})

describe('Admin order list branch attribution', () => {
  it('shows the handling branch under the customer name', () => {
    renderOrderDetail({ ...orderBase, current_branch_name: 'Chi nhánh Củ Chi', current_branch_code: 'CN02' })

    expect(screen.getByText('Chi nhánh Củ Chi · CN02')).toBeInTheDocument()
  })

  it('labels orders without a branch instead of leaving the cell blank', () => {
    renderOrderDetail({ ...orderBase, current_branch_name: null, current_branch_code: null })

    expect(screen.getByText('Chưa gán chi nhánh')).toBeInTheDocument()
  })

  it('does not present hardcoded counts as status totals', () => {
    renderOrderDetail(orderBase)

    const statusSelect = screen.getByRole('option', { name: 'Chờ xác nhận' })
    expect(statusSelect).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Đã xác nhận \/ sẵn sàng giao \(1\)/ })).not.toBeInTheDocument()
  })
})

const internalOrder = {
  ...orderBase,
  status: 1,
  branch_id: 4,
  current_branch_name: 'Chi nhánh Củ Chi',
  current_branch_code: 'CN02',
  ghn_info: { ...orderBase.ghn_info, deliveryType: 'INTERNAL' },
}

const sameBranchShipper = {
  id: 'shipper-1', full_name: 'Nguyễn Văn A', email: 'a@example.com',
  branch_id: 4, isVerified: 1, branch: { name: 'Chi nhánh Củ Chi', code: 'CN02' },
}

const otherBranchShipper = {
  id: 'shipper-2', full_name: 'Trần Văn B', email: 'b@example.com',
  branch_id: 9, isVerified: 1, branch: { name: 'Chi nhánh Hà Nội', code: 'HN01' },
}

async function openAssignmentModal(order, shippers) {
  const user = userEvent.setup()
  render(
    <AdminOrderTable
      orders={[order]}
      total={1}
      page={1}
      totalPages={1}
      shippers={shippers}
      shippersLoading={false}
      onLoadShippers={vi.fn()}
      onAssignOrder={vi.fn()}
    />
  )
  await user.click(screen.getByRole('button', { name: 'Phân công' }))
  return screen.findByText('Phân công shipper nội thành')
}

describe('Admin shipper assignment modal branch handling', () => {
  it('shows the order branch inside the assignment modal', async () => {
    await openAssignmentModal(internalOrder, [sameBranchShipper])

    expect(screen.getByText(/Chi nhánh: Chi nhánh Củ Chi · CN02/)).toBeInTheDocument()
  })

  it('lists only verified shippers from the order branch with their branch label', async () => {
    await openAssignmentModal(internalOrder, [sameBranchShipper, otherBranchShipper])

    const sameBranchOption = await screen.findByRole('option', { name: /Nguyễn Văn A/ })
    expect(sameBranchOption).toHaveTextContent('Chi nhánh Củ Chi (CN02)')
    expect(screen.queryByRole('option', { name: /Trần Văn B/ })).not.toBeInTheDocument()
  })

  it('warns and disables confirmation when the order branch has no usable shipper', async () => {
    await openAssignmentModal(internalOrder, [otherBranchShipper])

    expect(screen.getByText('Chi nhánh này hiện chưa có shipper nào đang hoạt động.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Xác nhận phân công' })).toBeDisabled()
  })
})
