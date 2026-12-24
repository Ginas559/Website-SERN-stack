import { useCallback, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import AdminDashboard from '../components/AdminDashboard'
import store from '../store'
import orderService from '../services/orderService'
import userService from '../services/userService'
import branchService from '../services/branchService'
import discountService from '../services/discountService'
import reviewService from '../services/reviewService'
import statisticsService from '../services/statisticsService'
import bookService from '../services/bookService'
import categoryService from '../services/categoryService'

vi.mock('../services/branchService', () => ({
  default: {
    getAdminBranches: vi.fn(async () => ({
      data: [{
        id: 7,
        name: 'Chi nhánh Củ Chi',
        code: 'CN07',
        address: '1 Lê Lợi',
        is_active: 1,
        isDelete: 0,
        staff: { verifiedManagers: 1, managerName: 'Manager One', employees: 2, shippers: 1, pendingManagers: 0 },
      }],
    })),
    getBranchInventory: vi.fn(async () => ({
      data: {
        items: [{ book_id: 11, title: 'Sách Dế Mèn', author: 'Tô Hoài', isbn: '978123', quantity: 4, total_quantity: 9 }],
        total: 1,
        totalPages: 1,
      },
    })),
    updateBranchInventoryItem: vi.fn(async () => ({ data: {} })),
    createAdminBranch: vi.fn(async () => ({ data: {} })),
    updateAdminBranch: vi.fn(async () => ({ data: {} })),
    deleteAdminBranch: vi.fn(async () => ({ data: {} })),
  },
}))

vi.mock('../services/orderService', () => ({
  default: {
    getAdminOrders: vi.fn(async () => ({
      orders: [{
        id: 'a1b2c3d4-0000-0000-0000-000000000001',
        status: 1,
        total: 250000,
        total_quantity: 2,
        payment_method: 'VNPAY',
        customer_name: 'Khách A',
        createdAt: '2026-12-01T08:00:00.000Z',
        ghn_info: { deliveryType: 'INTERNAL' },
        current_branch_name: 'Chi nhánh Củ Chi',
        current_branch_code: 'CN07',
        branch_id: 7,
      }],
      total: 1,
      totalPages: 1,
    })),
    updateOrderStatus: vi.fn(),
    updateAdminOrderStatus: vi.fn(),
    assignOrderToShipper: vi.fn(),
    assignAdminOrderToShipper: vi.fn(),
  },
}))

vi.mock('../services/userService', () => ({
  default: {
    getAdminUsers: vi.fn(async () => ({
      users: [
        { id: 'emp-1', full_name: 'Nhân viên One', email: 'emp@x.com', role: 'Employee', isVerified: 1, isDelete: 0, isVip: 0, createdAt: '2026-01-01T00:00:00.000Z', branchName: 'Chi nhánh Củ Chi', branchCode: 'CN07' },
        { id: 'shp-1', full_name: 'Shipper One', email: 'shp@x.com', role: 'Shipper', isVerified: 1, isDelete: 0, isVip: 0, createdAt: '2026-01-02T00:00:00.000Z', branchName: 'Chi nhánh Củ Chi', branchCode: 'CN07' },
      ],
      total: 2,
      totalPages: 1,
    })),
    createStaffAccount: vi.fn(),
    blockUser: vi.fn(),
    restoreUser: vi.fn(),
    transferStaffBranch: vi.fn(),
    changeStaffRole: vi.fn(),
  },
}))

vi.mock('../services/discountService', () => ({
  default: {
    getAdminDiscounts: vi.fn(async () => ({ discounts: [], total: 0, totalPages: 1 })),
    createDiscount: vi.fn(),
    updateDiscount: vi.fn(),
    changeDiscountStatus: vi.fn(),
  },
}))

vi.mock('../services/reviewService', () => ({
  default: {
    adminGetReviews: vi.fn(async () => ({ comments: [], total: 0, totalPages: 1 })),
    adminChangeReviewStatus: vi.fn(),
  },
}))

vi.mock('../services/statisticsService', () => ({
  default: {
    getSummary: vi.fn(async () => ({
      overview: { revenue: {}, orders: {}, books: {}, users: {}, reviews: {}, promotions: {} },
      topBooks: [],
      recentOrders: [],
      revenueChart: [],
      categories: [],
    })),
    getOverview: vi.fn(),
    getRevenueOrders: vi.fn(),
  },
}))

vi.mock('../services/bookService', () => ({
  default: {
    getAdminBooks: vi.fn(async () => ({ books: [], total: 0, totalPages: 1 })),
    getAll: vi.fn(async () => ({ books: [], total: 0, totalPages: 1 })),
    create: vi.fn(),
    update: vi.fn(),
    updateStatus: vi.fn(),
  },
}))

vi.mock('../services/categoryService', () => ({
  default: {
    getAll: vi.fn(async () => ({ categories: [] })),
    getPublicAll: vi.fn(async () => ({ categories: [] })),
    create: vi.fn(),
    update: vi.fn(),
    updateStatus: vi.fn(),
  },
}))

const ADMIN_NAV_LABELS = [
  'Tổng quan',
  'Quản lý Ấn phẩm Sách',
  'Quản lý Thể loại Sách',
  'Quản lý Đơn hàng',
  'Quản lý Khuyến mãi',
  'Quản lý Người dùng',
  'Chi nhánh & tồn kho',
  'Quản lý Đánh giá & Bình luận',
  'Nhật ký quản trị',
]

// AdminDashboard tabs are externally controlled, so the harness owns the active tab state
const renderDashboard = ({ activeAdminTab, ...props }) => {
  const Harness = () => {
    const [tab, setTab] = useState(activeAdminTab)
    const onAdminTabChange = useCallback((next) => setTab(next), [])
    return (
      <Provider store={store}>
        <AdminDashboard userRole="Admin" {...props} activeAdminTab={tab} onAdminTabChange={onAdminTabChange} />
      </Provider>
    )
  }
  return render(<Harness />)
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('AdminDashboard role scoping (KAN-203)', () => {
  it('keeps all nine admin tabs and every admin data source for Admin', async () => {
    renderDashboard({ userRole: 'Admin', activeAdminTab: 'overview' })

    for (const label of ADMIN_NAV_LABELS) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.getByText('Quản trị hệ thống')).toBeInTheDocument()

    await waitFor(() => {
      expect(statisticsService.getSummary).toHaveBeenCalled()
      expect(orderService.getAdminOrders).toHaveBeenCalled()
      expect(userService.getAdminUsers).toHaveBeenCalled()
      expect(discountService.getAdminDiscounts).toHaveBeenCalled()
      expect(reviewService.adminGetReviews).toHaveBeenCalled()
      expect(branchService.getAdminBranches).toHaveBeenCalled()
      expect(bookService.getAdminBooks).toHaveBeenCalled()
      expect(categoryService.getAll).toHaveBeenCalled()
    })
    // Branch dropdown stays available for Admin in the overview header
    expect(screen.getByLabelText('Lọc tổng quan theo chi nhánh')).toBeInTheDocument()
  })

  it('limits Manager to four tabs and never calls Admin-only APIs', async () => {
    renderDashboard({ userRole: 'Manager', activeAdminTab: 'overview' })

    expect(screen.getByRole('button', { name: 'Tổng quan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quản lý Đơn hàng' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quản lý Người dùng' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chi nhánh & tồn kho' })).toBeInTheDocument()
    for (const hidden of ['Quản lý Ấn phẩm Sách', 'Quản lý Thể loại Sách', 'Quản lý Khuyến mãi', 'Quản lý Đánh giá & Bình luận', 'Nhật ký quản trị']) {
      expect(screen.queryByRole('button', { name: hidden })).not.toBeInTheDocument()
    }
    expect(screen.getByText('Quản lý chi nhánh')).toBeInTheDocument()

    await waitFor(() => {
      expect(statisticsService.getSummary).toHaveBeenCalled()
      expect(orderService.getAdminOrders).toHaveBeenCalled()
      expect(userService.getAdminUsers).toHaveBeenCalled()
      expect(branchService.getAdminBranches).toHaveBeenCalled()
    })
    expect(bookService.getAdminBooks).not.toHaveBeenCalled()
    expect(categoryService.getAll).not.toHaveBeenCalled()
    expect(discountService.getAdminDiscounts).not.toHaveBeenCalled()
    expect(reviewService.adminGetReviews).not.toHaveBeenCalled()

    // Branch selector is locked to the manager's own branch badge
    await waitFor(() => expect(screen.getByText('Chi nhánh Củ Chi (CN07)')).toBeInTheDocument())
    expect(screen.queryByLabelText('Lọc tổng quan theo chi nhánh')).not.toBeInTheDocument()

    // Status updates go through the branch-scoped admin route
    await userEvent.click(screen.getByRole('button', { name: 'Quản lý Đơn hàng' }))
    await userEvent.click(await screen.findByRole('button', { name: /Chỉnh sửa/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Lưu trạng thái' }))
    await waitFor(() => expect(orderService.updateAdminOrderStatus).toHaveBeenCalled())
    expect(orderService.updateOrderStatus).not.toHaveBeenCalled()
  })

  it('restricts the Manager users tab to read-only staff view', async () => {
    renderDashboard({ userRole: 'Manager', activeAdminTab: 'users' })
    await screen.findByText('Nhân viên One')

    expect(screen.getByRole('button', { name: 'Chi nhánh & tồn kho' })).toBeInTheDocument()
    expect(screen.queryByText('+ Tạo tài khoản nhân viên')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quản lý' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Khóa|Mở khóa/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Lọc theo chi nhánh')).not.toBeInTheDocument()

    const roleFilter = screen.getByText('Tất cả vai trò').closest('select')
    expect(within(roleFilter).queryByRole('option', { name: 'Quản trị viên' })).not.toBeInTheDocument()
    expect(within(roleFilter).queryByRole('option', { name: 'Khách hàng' })).not.toBeInTheDocument()
    expect(within(roleFilter).getByRole('option', { name: 'Shipper' })).toBeInTheDocument()
    expect(within(roleFilter).getByRole('option', { name: 'Employee' })).toBeInTheDocument()
  })

  it('limits Employee to orders + branches, defaults to orders, and locks inventory read-only', async () => {
    renderDashboard({ userRole: 'Employee', activeAdminTab: 'orders' })

    expect(screen.getByRole('button', { name: 'Quản lý Đơn hàng' })).toHaveClass('active')
    expect(screen.getByRole('button', { name: 'Chi nhánh & tồn kho' })).toBeInTheDocument()
    for (const hidden of ['Tổng quan', 'Quản lý Ấn phẩm Sách', 'Quản lý Thể loại Sách', 'Quản lý Khuyến mãi', 'Quản lý Người dùng', 'Quản lý Đánh giá & Bình luận', 'Nhật ký quản trị']) {
      expect(screen.queryByRole('button', { name: hidden })).not.toBeInTheDocument()
    }
    expect(screen.getByText('Vận hành chi nhánh')).toBeInTheDocument()

    await waitFor(() => expect(orderService.getAdminOrders).toHaveBeenCalled())
    expect(statisticsService.getSummary).not.toHaveBeenCalled()
    expect(userService.getAdminUsers).not.toHaveBeenCalled()
    expect(bookService.getAdminBooks).not.toHaveBeenCalled()
    expect(categoryService.getAll).not.toHaveBeenCalled()
    expect(discountService.getAdminDiscounts).not.toHaveBeenCalled()
    expect(reviewService.adminGetReviews).not.toHaveBeenCalled()

    // No shipper assignment for Employees, branch filter hidden
    await screen.findByText('Khách A')
    expect(screen.queryByRole('button', { name: /Phân công/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Tất cả chi nhánh')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Chi nhánh & tồn kho' }))
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenCalledWith(7, expect.anything()))
    expect(branchService.createAdminBranch).not.toHaveBeenCalled()
    expect(screen.queryByText('+ Thêm chi nhánh')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sửa' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xóa' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Kích hoạt|Tắt/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lưu tồn kho' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Tồn kho Sách Dế Mèn')).toBeDisabled()
  })

  it('lets Manager edit branch inventory (but not branch CRUD)', async () => {
    renderDashboard({ userRole: 'Manager', activeAdminTab: 'branches' })
    await screen.findByText('Chi nhánh Củ Chi')

    expect(screen.queryByText('+ Thêm chi nhánh')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sửa' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xóa' })).not.toBeInTheDocument()

    // Inventory auto-opens for the single scoped branch and stays editable
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenCalledWith(7, expect.anything()))
    const saveButton = await screen.findByRole('button', { name: 'Lưu tồn kho' })
    expect(screen.getByLabelText('Tồn kho Sách Dế Mèn')).toBeEnabled()

    await userEvent.click(saveButton)
    await waitFor(() => expect(branchService.updateBranchInventoryItem).toHaveBeenCalledWith(7, 11, 4))
  })
})
