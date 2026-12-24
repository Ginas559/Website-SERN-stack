import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminBranchManagement from '../components/AdminBranchManagement'
import AdminBookModal from '../components/AdminBookModal'
import AdminOverviewDashboard from '../components/AdminOverviewDashboard'
import branchService from '../services/branchService'
import shippingService from '../services/shippingService'
import statisticsService from '../services/statisticsService'
import { buildRouteUrl, parseRouteFromSearch } from '../utils/navigationHistory'

vi.mock('../services/branchService', () => ({
  default: {
    getBranchInventory: vi.fn(),
    updateBranchInventoryItem: vi.fn(),
  },
}))

vi.mock('../services/shippingService', () => ({
  default: { getDistricts: vi.fn(), getWards: vi.fn() },
}))

vi.mock('../services/statisticsService', () => ({
  default: { getSummary: vi.fn() },
}))

const branches = [{
  id: 7,
  code: 'HCM-07',
  name: 'Chi nhánh Quận 1',
  address: '1 Nguyễn Huệ',
  district_id: 1458,
  district_name: 'Quận 1',
  is_active: 0,
  is_default: 0,
}]

const inventoryPageOne = {
  data: {
    items: [
      { book_id: 11, title: 'Sách A', author: 'Tác giả A', isbn: 'ISBN-A', quantity: 3, total_quantity: 20 },
      { book_id: 12, title: 'Sách B', author: 'Tác giả B', isbn: 'ISBN-B', quantity: 8, total_quantity: 20 },
    ],
    total: 25,
    page: 1,
    limit: 20,
    totalPages: 2,
  },
}

function renderBranches(props = {}) {
  return render(<AdminBranchManagement branches={branches} {...props} />)
}

afterEach(() => cleanup())
beforeEach(() => {
  vi.resetAllMocks()
  shippingService.getDistricts.mockResolvedValue({ data: [{ districtId: 1458, districtName: 'Quận 1' }] })
  shippingService.getWards.mockResolvedValue({ data: [{ wardCode: 'W1458-01', wardName: 'Phường Bến Nghé' }] })
  branchService.getBranchInventory.mockResolvedValue(inventoryPageOne)
  branchService.updateBranchInventoryItem.mockResolvedValue({ status: 'success' })
  statisticsService.getSummary.mockResolvedValue({ overview: {}, revenueChart: { chartData: [] }, topBooks: [], categories: [], recentOrders: [], promotionAnalytics: {}, reviewAnalytics: {} })
})

describe('Admin branch CRUD and inventory', () => {
  it('creates an HCMC-only branch and keeps new branches inactive', async () => {
    const user = userEvent.setup()
    const onCreate = vi.fn().mockResolvedValue({})
    renderBranches({ branches: [], onCreate })

    await user.click(screen.getByRole('button', { name: '+ Thêm chi nhánh' }))
    await user.type(screen.getByLabelText('Mã chi nhánh *'), 'hcm-08')
    await user.type(screen.getByLabelText('Tên chi nhánh *'), 'Chi nhánh mới')
    await user.type(screen.getByLabelText('Số nhà, ngõ/ngách, tên đường cụ thể *'), '8 Lê Lợi')
    await user.selectOptions(screen.getByLabelText('Quận/Huyện *'), '1458')
    await waitFor(() => expect(screen.getByLabelText('Phường/Xã *')).not.toBeDisabled())
    await user.selectOptions(screen.getByLabelText('Phường/Xã *'), 'W1458-01')
    await user.type(screen.getByLabelText('Số điện thoại'), '0900000000')
    await user.click(screen.getByRole('button', { name: 'Tạo chi nhánh' }))

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({
      code: 'HCM-08',
      name: 'Chi nhánh mới',
      address: '8 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
      phone: '0900000000',
      provinceId: 202,
      provinceName: 'TP. Hồ Chí Minh',
      districtId: 1458,
      districtName: 'Quận 1',
      wardCode: 'W1458-01',
      wardName: 'Phường Bến Nghé',
    }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('isActive')
  })

  it('updates a branch and displays activation guard errors from the API', async () => {
    const user = userEvent.setup()
    const onUpdate = vi.fn().mockRejectedValue({
      response: { data: { message: 'Chi nhánh cần đúng một Manager đã xác minh.' } },
    })
    renderBranches({ onUpdate })

    await user.click(screen.getByRole('button', { name: 'Sửa' }))
    await user.clear(screen.getByLabelText('Tên chi nhánh *'))
    await user.type(screen.getByLabelText('Tên chi nhánh *'), 'Tên đã sửa')
    await waitFor(() => expect(screen.getByLabelText('Phường/Xã *')).not.toBeDisabled())
    await user.selectOptions(screen.getByLabelText('Phường/Xã *'), 'W1458-01')
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'Tên đã sửa' })))
    expect((await screen.findAllByRole('alert')).some((alert) => alert.textContent.includes('Chi nhánh cần đúng một Manager đã xác minh.'))).toBe(true)
    expect(screen.getByRole('region', { name: /Chỉnh sửa chi nhánh/i })).toBeInTheDocument()
  })

  it('shows delete guard errors and does not dismiss confirmation on failure', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn()
      .mockRejectedValueOnce(new Error('Không thể xóa chi nhánh còn tồn kho.'))
      .mockResolvedValueOnce({})
    renderBranches({ onDelete })

    await user.click(screen.getByRole('button', { name: 'Xóa', exact: true }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Xóa chi nhánh' }))

    expect((await screen.findAllByRole('alert')).some((alert) => alert.textContent.includes('Không thể xóa chi nhánh còn tồn kho.'))).toBe(true)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onDelete).toHaveBeenCalledTimes(1)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa chi nhánh' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks for confirmation before deactivating a branch', async () => {
    const user = userEvent.setup()
    const onUpdate = vi.fn().mockResolvedValue({})
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], onUpdate })

    await user.click(screen.getByRole('button', { name: 'Tắt' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/tách khỏi tổng tồn kho/)).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: 'Ngừng hoạt động' }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(7, { isActive: false }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('runs activation without a confirmation dialog and keeps the guard error visible', async () => {
    const user = userEvent.setup()
    const onUpdate = vi.fn().mockResolvedValue({})
    renderBranches({ onUpdate })

    await user.click(screen.getByRole('button', { name: 'Kích hoạt' }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(7, { isActive: true }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('loads, searches, filters low stock, paginates and updates branch quantities', async () => {
    const user = userEvent.setup()
    branchService.getBranchInventory
      .mockResolvedValueOnce(inventoryPageOne)
      .mockResolvedValueOnce({ data: { items: [inventoryPageOne.data.items[0]], total: 1, page: 1, totalPages: 1 } })
      .mockResolvedValueOnce({ data: { items: [inventoryPageOne.data.items[0]], total: 21, page: 2, totalPages: 2 } })
      .mockResolvedValue({ data: { items: [inventoryPageOne.data.items[0]], total: 1, page: 1, totalPages: 1 } })
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }] })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenLastCalledWith(7, { page: 1, limit: 20 })

    await user.type(screen.getByRole('searchbox', { name: 'Tìm sách trong tồn kho' }), 'sách a')
    await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenLastCalledWith(7, { page: 1, limit: 20, search: 'sách a' }))

    await user.click(screen.getByRole('checkbox', { name: 'Chỉ tồn kho thấp (≤ 5)' }))
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenLastCalledWith(7, { page: 1, limit: 20, search: 'sách a', lowStock: '1' }))

    await user.click(screen.getByRole('button', { name: 'Trang sau »' }))
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenLastCalledWith(7, { page: 2, limit: 20, search: 'sách a', lowStock: '1' }))

    const quantityInput = screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })
    await user.clear(quantityInput)
    await user.type(quantityInput, '14')
    await user.click(screen.getByRole('button', { name: 'Lưu tồn kho' }))
    await waitFor(() => expect(branchService.updateBranchInventoryItem).toHaveBeenCalledWith(7, 11, 14))
  })

  it('announces a saved quantity and updates the row in place without refetching the page', async () => {
    const user = userEvent.setup()
    const onNotice = vi.fn()
    branchService.updateBranchInventoryItem.mockResolvedValueOnce({
      status: 'success',
      message: 'Cập nhật tồn kho chi nhánh thành công.',
      data: { branch_id: 7, book_id: 11, quantity: 14, total_quantity: 31 },
    })
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], onNotice })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    await screen.findByText('Sách A')
    const loadsBeforeSave = branchService.getBranchInventory.mock.calls.length

    const quantityInput = screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })
    await user.clear(quantityInput)
    await user.type(quantityInput, '14')
    await user.click(screen.getAllByRole('button', { name: 'Lưu tồn kho' })[0])

    await waitFor(() => expect(onNotice).toHaveBeenCalled())
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(loadsBeforeSave)
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).toHaveValue(14)
    expect(screen.getByRole('cell', { name: '31' })).toBeInTheDocument()
    expect(onNotice).toHaveBeenCalledWith('Đã lưu tồn kho “Sách A” tại Chi nhánh Quận 1: 14 cuốn.')
  })

  it('locks inventory editing and offers the activation path for an inactive branch', async () => {
    const user = userEvent.setup()
    const onCreateManager = vi.fn()
    renderBranches({ onCreateManager })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    await screen.findByText('Sách A')

    expect(screen.getByText(/tồn kho đang bị khoá sửa/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Tồn kho · Chi nhánh Quận 1 · chưa hoạt động/ })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Lưu tồn kho' })[0]).toBeDisabled()
    expect(branchService.updateBranchInventoryItem).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Tạo tài khoản Manager' }))
    expect(onCreateManager).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }))
  })

  it('surfaces the server rejection when a branch was deactivated in another session', async () => {
    const user = userEvent.setup()
    const onNotice = vi.fn()
    const onError = vi.fn()
    branchService.updateBranchInventoryItem.mockRejectedValueOnce({
      response: { data: { message: 'Không thể chỉnh tồn kho của chi nhánh chưa được kích hoạt.' } },
    })
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], onNotice, onError })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    await screen.findByText('Sách A')
    const quantityInput = screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })
    await user.clear(quantityInput)
    await user.type(quantityInput, '9')
    await user.click(screen.getAllByRole('button', { name: 'Lưu tồn kho' })[0])

    await waitFor(() => expect(onError).toHaveBeenCalledWith('Không thể chỉnh tồn kho của chi nhánh chưa được kích hoạt.'))
    expect(screen.getByRole('alert')).toHaveTextContent('chưa được kích hoạt')
    expect(onNotice).not.toHaveBeenCalled()
    expect(quantityInput).toHaveValue(9)
  })

  it('shows loading and empty inventory states and retries a failed request', async () => {
    const user = userEvent.setup()
    let finishLoad
    branchService.getBranchInventory
      .mockReturnValueOnce(new Promise((resolve) => { finishLoad = resolve }))
      .mockRejectedValueOnce(new Error('Inventory unavailable'))
      .mockResolvedValueOnce({ data: { items: [], total: 0, totalPages: 1 } })
    renderBranches()

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(screen.getByText('Đang tải tồn kho...')).toBeInTheDocument()
    await act(async () => finishLoad({ data: { items: [], total: 0, totalPages: 1 } }))
    expect(await screen.findByText('Không tìm thấy sách phù hợp.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đóng kho hàng' }))
    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Inventory unavailable')
    await user.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText('Không tìm thấy sách phù hợp.')).toBeInTheDocument()
  })

  it('prevents duplicate branch submissions while a create request is pending', async () => {
    const user = userEvent.setup()
    let finishCreate
    const onCreate = vi.fn(() => new Promise((resolve) => { finishCreate = resolve }))
    renderBranches({ branches: [], onCreate })
    await user.click(screen.getByRole('button', { name: '+ Thêm chi nhánh' }))
    await user.type(screen.getByLabelText('Mã chi nhánh *'), 'hcm-10')
    await user.type(screen.getByLabelText('Tên chi nhánh *'), 'Chi nhánh 10')
    await user.type(screen.getByLabelText('Số nhà, ngõ/ngách, tên đường cụ thể *'), '10 Đồng Khởi')
    await user.selectOptions(screen.getByLabelText('Quận/Huyện *'), '1458')
    await waitFor(() => expect(screen.getByLabelText('Phường/Xã *')).not.toBeDisabled())
    await user.selectOptions(screen.getByLabelText('Phường/Xã *'), 'W1458-01')
    await user.click(screen.getByRole('button', { name: 'Tạo chi nhánh' }))
    expect(screen.getByRole('button', { name: 'Đang lưu...' })).toBeDisabled()
    expect(onCreate).toHaveBeenCalledTimes(1)
    await act(async () => finishCreate({}))
  })

  it('prevents duplicate quantity submissions while an inventory update is pending', async () => {
    const user = userEvent.setup()
    let finishQuantityUpdate
    branchService.updateBranchInventoryItem.mockReturnValueOnce(new Promise((resolve) => { finishQuantityUpdate = resolve }))
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }] })
    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    await screen.findByText('Sách A')
    await user.click(screen.getAllByRole('button', { name: 'Lưu tồn kho' })[0])
    expect(screen.getByRole('button', { name: 'Đang lưu...' })).toBeDisabled()
    expect(branchService.updateBranchInventoryItem).toHaveBeenCalledTimes(1)
    await act(async () => finishQuantityUpdate({}))
  })

  it('filters overview requests by branch and labels metrics without branch attribution', async () => {
    const user = userEvent.setup()
    render(<AdminOverviewDashboard branches={[
      { id: 7, code: 'HCM-07', name: 'Chi nhánh Quận 1', isDelete: 0 },
    ]} />)

    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenCalledWith({ timeRange: '7days', groupBy: 'day' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc tổng quan theo chi nhánh' }), '7')
    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenLastCalledWith({ timeRange: '7days', groupBy: 'day', branchId: 7 }))
    expect(screen.getByText('Số liệu vận hành theo chi nhánh · Một số chỉ số toàn hệ thống')).toBeInTheDocument()
    expect(screen.getByText(/Độc Giả Hệ Thống · Toàn hệ thống/)).toBeInTheDocument()
  })

  it('keeps the same overview header structure for all-system and branch filters', async () => {
    const user = userEvent.setup()
    render(<AdminOverviewDashboard branches={[{ id: 7, code: 'HCM-07', name: 'Chi nhánh Quận 1', isDelete: 0 }]} />)
    const header = document.querySelector('.overview-header-bar')
    const controls = document.querySelector('.overview-controls')
    expect(header).toHaveClass('overview-header-bar')
    expect(controls.parentElement).toBe(header)
    const initialControlsCount = controls.children.length

    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc tổng quan theo chi nhánh' }), '7')
    expect(await screen.findByText('Số liệu vận hành theo chi nhánh · Một số chỉ số toàn hệ thống')).toBeInTheDocument()
    expect(controls.parentElement).toBe(header)
    expect(controls.children.length).toBe(initialControlsCount)
    expect(document.querySelector('.overview-global-data-note')).toBeInTheDocument()
  })

  it('keeps the branch filter while the overview time range and grouping change', async () => {
    const user = userEvent.setup()
    render(<AdminOverviewDashboard branches={[
      { id: 7, code: 'HCM-07', name: 'Chi nhánh Quận 1', isDelete: 0 },
    ]} />)

    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenCalledWith({ timeRange: '7days', groupBy: 'day' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Lọc tổng quan theo chi nhánh' }), '7')
    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenLastCalledWith({ timeRange: '7days', groupBy: 'day', branchId: 7 }))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Chọn khoảng thời gian tổng quan' }), '30days')
    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenLastCalledWith({ timeRange: '30days', groupBy: 'day', branchId: 7 }))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Nhóm biểu đồ theo' }), 'month')
    await waitFor(() => expect(statisticsService.getSummary).toHaveBeenLastCalledWith({ timeRange: '30days', groupBy: 'month', branchId: 7 }))
  })

  it('shows branch stock as read-only and omits it from the book edit payload', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue({})
    render(<AdminBookModal
      isOpen
      mode="edit"
      categories={[]}
      onClose={vi.fn()}
      onSave={onSave}
      book={{
        id: 150,
        title: 'Sách Biên Tập',
        author: 'Tác Giả',
        isbn: '9780132350884',
        publisher: 'Nhà xuất bản Trẻ',
        price: 100000,
        purchase_price: 50000,
        discount: 10,
        quantity: 16,
        publication_year: 2008,
        edition: 'Tái bản',
        description: 'Mô tả ngắn',
        image: '',
        publication_date: '2008-08-01',
        categories: [],
      }}
    />)

    const stockInput = document.querySelector('input[name="quantity"]')
    expect(stockInput).toHaveValue(16)
    expect(stockInput).toHaveAttribute('readonly')

    await user.click(screen.getByRole('button', { name: 'Cập nhật' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const payload = onSave.mock.calls[0][0]
    expect(payload).not.toHaveProperty('quantity')
    expect(payload).toEqual(expect.objectContaining({ title: 'Sách Biên Tập', price: 100000 }))
  })

  it('omits purchase price and initial stock inputs when creating a new book', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue({})
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={onSave} />)

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    expect(field('purchase_price')).toBeNull()
    expect(field('quantity')).toBeNull()

    await user.type(field('title'), 'Sách Mới')
    await user.type(field('author'), 'Tác Giả Mới')
    await user.type(field('isbn'), '9780132350884')
    await user.type(field('publisher'), 'Nhà xuất bản Tổng Hợp')
    await user.type(field('price'), '120000')

    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const payload = onSave.mock.calls[0][0]
    expect(payload).not.toHaveProperty('purchase_price')
    expect(payload).not.toHaveProperty('quantity')
    expect(payload).toEqual(expect.objectContaining({ title: 'Sách Mới', price: 120000, discount: 0 }))
  })

  it('shows a backend create-book error from the modal', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockRejectedValue({
      message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.',
      status: 409,
    })
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={onSave} />)

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    await user.type(field('title'), 'Sách Mới')
    await user.type(field('author'), 'Tác Giả')
    await user.type(field('isbn'), '9780132350884')
    await user.type(field('publisher'), 'Nhà Xuất Bản')
    await user.type(field('price'), '120000')
    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))

    expect(await screen.findAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('ISBN này đã được gán cho một ấn phẩm đang kinh doanh.')
  })

  it('shows a backend update-book error from the modal', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockRejectedValue({
      message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.',
      status: 409,
    })
    render(<AdminBookModal
      isOpen
      mode="edit"
      categories={[]}
      onClose={vi.fn()}
      onSave={onSave}
      book={{
        id: 150,
        title: 'Sách Biên Tập',
        author: 'Tác Giả',
        isbn: '9780132350884',
        publisher: 'Nhà xuất bản Trẻ',
        price: 100000,
        discount: 10,
        quantity: 16,
      }}
    />)

    await user.click(screen.getByRole('button', { name: 'Cập nhật' }))
    expect(await screen.findAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('ISBN này đã được gán cho một ấn phẩm đang kinh doanh.')
  })

  it('uses a fallback when a rejected book operation has no usable message', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockRejectedValue({ message: '' })
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={onSave} />)

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    await user.type(field('title'), 'Sách Mới')
    await user.type(field('author'), 'Tác Giả')
    await user.type(field('isbn'), '9780132350884')
    await user.type(field('publisher'), 'Nhà Xuất Bản')
    await user.type(field('price'), '120000')
    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))

    expect(await screen.findAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Không thể lưu ấn phẩm.')
  })

  it('shows required-field errors in the shared alert banner', async () => {
    const user = userEvent.setup()
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Tiêu đề sách không được để trống.')
  })

  it('shows invalid ISBN format in the shared alert banner', async () => {
    const user = userEvent.setup()
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={vi.fn()} />)

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    await user.type(field('title'), 'Sách Mới')
    await user.type(field('author'), 'Tác Giả')
    await user.type(field('isbn'), '123')
    await user.type(field('publisher'), 'Nhà Xuất Bản')
    await user.type(field('price'), '120000')
    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('ISBN phải là mã ISBN-13 hợp lệ bắt đầu bằng 978 hoặc 979.')
  })

  it('clears the shared alert banner when the user edits data', async () => {
    const user = userEvent.setup()
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await user.type(document.querySelector('input[name="title"]'), 'Sách Mới')
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('keeps a backend validation message in the shared alert banner', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockRejectedValue({
      message: 'Giá bán sách phải lớn hơn 0.',
      status: 400,
    })
    render(<AdminBookModal isOpen mode="create" categories={[]} onClose={vi.fn()} onSave={onSave} />)

    const field = (name) => document.querySelector(`input[name="${name}"]`)
    await user.type(field('title'), 'Sách Mới')
    await user.type(field('author'), 'Tác Giả')
    await user.type(field('isbn'), '9780132350884')
    await user.type(field('publisher'), 'Nhà Xuất Bản')
    await user.type(field('price'), '120000')
    await user.click(screen.getByRole('button', { name: 'Thêm ấn phẩm' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Giá bán sách phải lớn hơn 0.')
  })

  it('shows barcode export errors in the shared alert banner', async () => {
    const user = userEvent.setup()
    const originalOpen = window.open
    window.open = vi.fn(() => null)
    render(<AdminBookModal
      isOpen
      mode="create"
      categories={[]}
      onClose={vi.fn()}
      onSave={vi.fn()}
    />)

    await user.type(document.querySelector('input[name="isbn"]'), '9780132350884')
    await user.click(screen.getByRole('button', { name: 'In' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Trình duyệt đã chặn cửa sổ in mã vạch.')
    window.open = originalOpen
  })

  it('uses the valid branches admin tab in route URLs', () => {
    const route = parseRouteFromSearch('?tab=admin&adminTab=branches')
    expect(route).toEqual({ tab: 'admin', bookId: null, adminTab: 'branches' })
    expect(buildRouteUrl(route, '/')).toBe('/?tab=admin&adminTab=branches')
  })
})

describe('Admin branch staff roster column', () => {
  it('names the verified Manager and counts staff per branch', () => {
    renderBranches({
      branches: [{
        ...branches[0],
        is_active: 1,
        staff: { verifiedManagers: 1, pendingManagers: 0, employees: 2, shippers: 3, managerName: 'Tuan Anh' },
      }],
    })

    expect(screen.getByText('Tuan Anh')).toBeInTheDocument()
    expect(screen.getByText('Employee 2 · Shipper 3')).toBeInTheDocument()
  })

  it('shows extra Managers and pending-OTP Managers instead of a bare count', () => {
    renderBranches({
      branches: [
        { ...branches[0], staff: { verifiedManagers: 2, pendingManagers: 0, employees: 0, shippers: 0, managerName: 'Anh Tu' } },
        { ...branches[0], id: 8, code: 'HCM-08', staff: { verifiedManagers: 0, pendingManagers: 1, employees: 0, shippers: 0, managerName: null } },
      ],
    })

    expect(screen.getByText('Anh Tu +1')).toBeInTheDocument()
    expect(screen.getByText('1 Manager chờ xác minh OTP')).toBeInTheDocument()
  })

  it('offers a Manager-account shortcut instead of a dead-end activation error', async () => {
    const user = userEvent.setup()
    const onCreateManager = vi.fn()
    const onUpdate = vi.fn().mockRejectedValue({
      response: {
        data: {
          message: 'Chỉ có thể kích hoạt chi nhánh khi có đúng một Manager đã xác minh OTP và đang hoạt động.',
          code: 'BRANCH_MANAGER_REQUIRED',
        },
      },
    })
    renderBranches({
      onUpdate,
      onCreateManager,
      branches: [{ ...branches[0], staff: { verifiedManagers: 0, pendingManagers: 0, employees: 0, shippers: 0, managerName: null } }],
    })

    await user.click(screen.getByRole('button', { name: 'Gán Manager' }))
    expect(onCreateManager).toHaveBeenCalledWith(expect.objectContaining({ id: 7, code: 'HCM-07' }))

    await user.click(screen.getByRole('button', { name: 'Kích hoạt' }))
    const banner = (await screen.findAllByRole('alert')).find((element) => element.textContent.includes('đúng một Manager'))
    expect(banner).toBeDefined()
    await user.click(within(banner).getByRole('button', { name: 'Tạo tài khoản Manager cho “Chi nhánh Quận 1”' }))
    expect(onCreateManager).toHaveBeenCalledTimes(2)
    expect(onUpdate).toHaveBeenCalledTimes(1)
  })

  it('hides the Manager shortcut once the branch has a verified Manager', () => {
    renderBranches({
      onCreateManager: vi.fn(),
      branches: [{ ...branches[0], staff: { verifiedManagers: 1, pendingManagers: 0, employees: 0, shippers: 0, managerName: 'Tuan Anh' } }],
    })

    expect(screen.queryByRole('button', { name: 'Gán Manager' })).not.toBeInTheDocument()
  })

  it('keeps activation as the only action when the branch already has a verified Manager', async () => {
    const user = userEvent.setup()
    const onUpdate = vi.fn().mockResolvedValue({})
    renderBranches({
      onCreateManager: vi.fn(),
      onUpdate,
      branches: [{ ...branches[0], staff: { verifiedManagers: 1, pendingManagers: 0, employees: 0, shippers: 0, managerName: 'Tuan Anh' } }],
    })

    await user.click(screen.getByRole('button', { name: 'Kích hoạt' }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(7, { isActive: true }))
    expect(screen.queryByRole('button', { name: 'Tạo tài khoản Manager cho “Chi nhánh Quận 1”' })).not.toBeInTheDocument()
  })

  it('explains why an inactive branch without a verified Manager cannot be activated', () => {
    renderBranches({
      branches: [{ ...branches[0], staff: { verifiedManagers: 0, pendingManagers: 0, employees: 0, shippers: 0, managerName: null } }],
    })

    expect(screen.getByText('Chưa có Manager')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Kích hoạt' })).toHaveAttribute(
      'title',
      expect.stringContaining('Cần đúng 1 Manager đã xác minh OTP'),
    )
  })
})

describe('Kho hàng button regression tests', () => {
  const twoBranches = [
    { ...branches[0], is_active: 1 },
    {
      id: 8,
      code: 'HCM-08',
      name: 'Chi nhánh Quận 3',
      address: '2 Võ Văn Tần',
      district_id: 1458,
      district_name: 'Quận 3',
      is_active: 1,
      is_default: 0,
    },
  ]

  const branchEightInventory = {
    data: {
      items: [
        { book_id: 21, title: 'Sách C', author: 'Tác giả C', isbn: 'ISBN-C', quantity: 5, total_quantity: 15 },
      ],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    },
  }

  it('loads on first Admin click and keeps inventory without loading or extra GET on second click', async () => {
    const user = userEvent.setup()
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], userRole: 'Admin' })

    expect(branchService.getBranchInventory).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: /Tồn kho/ })).not.toBeInTheDocument()

    const inventoryButton = screen.getByRole('button', { name: 'Kho hàng' })
    await user.click(inventoryButton)
    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(branchService.getBranchInventory).toHaveBeenCalledWith(7, { page: 1, limit: 20 })

    await user.click(inventoryButton)
    expect(screen.getByText('Sách A')).toBeInTheDocument()
    expect(screen.getByText('Sách B')).toBeInTheDocument()
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Đóng kho hàng' })).toBeInTheDocument()
  })

  it('keeps inventory visible and preserves read-only access when Employee clicks Kho hàng on the open branch', async () => {
    const user = userEvent.setup()
    renderBranches({
      branches: [{ ...branches[0], is_active: 1 }],
      userRole: 'Employee',
      readOnlyInventory: true,
    })

    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Đóng kho hàng' })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Lưu tồn kho' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(screen.getByText('Sách A')).toBeInTheDocument()
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).toBeDisabled()
  })

  it('keeps inventory visible and preserves edit access when Manager clicks Kho hàng on the open branch', async () => {
    const user = userEvent.setup()
    renderBranches({
      branches: [{ ...branches[0], is_active: 1 }],
      userRole: 'Manager',
      readOnlyInventory: false,
    })

    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Đóng kho hàng' })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).not.toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(screen.getByText('Sách A')).toBeInTheDocument()
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('spinbutton', { name: 'Tồn kho Sách A' })).not.toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Lưu tồn kho' })[0]).not.toBeDisabled()
  })

  it('still sends a new request when clicking Làm mới', async () => {
    const user = userEvent.setup()
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], userRole: 'Admin' })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    await screen.findByText('Sách A')
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Làm mới' }))
    await waitFor(() => expect(branchService.getBranchInventory).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Sách A')).toBeInTheDocument()
  })

  it('loads new branch inventory without displaying stale data when switching branches', async () => {
    const user = userEvent.setup()
    let finishSecondBranch
    branchService.getBranchInventory
      .mockResolvedValueOnce(inventoryPageOne)
      .mockReturnValueOnce(new Promise((resolve) => { finishSecondBranch = resolve }))
    renderBranches({ branches: twoBranches, userRole: 'Admin' })

    const buttons = screen.getAllByRole('button', { name: 'Kho hàng' })
    await user.click(buttons[0])
    expect(await screen.findByText('Sách A')).toBeInTheDocument()

    await user.click(buttons[1])
    expect(screen.queryByText('Sách A')).not.toBeInTheDocument()
    expect(screen.getByText('Đang tải tồn kho...')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenLastCalledWith(8, { page: 1, limit: 20 })

    await act(async () => finishSecondBranch(branchEightInventory))
    expect(await screen.findByText('Sách C')).toBeInTheDocument()
    expect(screen.queryByText('Sách A')).not.toBeInTheDocument()
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(2)
  })

  it('ends loading on API error and allows retrying with a new request', async () => {
    const user = userEvent.setup()
    branchService.getBranchInventory
      .mockRejectedValueOnce(new Error('Không thể kết nối kho'))
      .mockResolvedValueOnce(inventoryPageOne)
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], userRole: 'Admin' })

    await user.click(screen.getByRole('button', { name: 'Kho hàng' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối kho')
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(screen.getByText('Không thể hiển thị tồn kho.')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(2)
  })

  it('does not get stuck loading when clicking Kho hàng repeatedly', async () => {
    const user = userEvent.setup()
    renderBranches({ branches: [{ ...branches[0], is_active: 1 }], userRole: 'Admin' })

    const inventoryButton = screen.getByRole('button', { name: 'Kho hàng' })
    await user.click(inventoryButton)
    await user.click(inventoryButton)
    await user.click(inventoryButton)

    expect(await screen.findByText('Sách A')).toBeInTheDocument()
    expect(screen.queryByText('Đang tải tồn kho...')).not.toBeInTheDocument()
    expect(branchService.getBranchInventory).toHaveBeenCalledTimes(1)
  })
})
