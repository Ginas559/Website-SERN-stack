import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import App from '../App'
import store from '../store'
import bookService from '../services/bookService'
import categoryService from '../services/categoryService'

vi.mock('../services/notificationSocket', () => ({
  NOTIFICATION_EVENTS: { new: 'notification:new', read: 'notification:read', readAll: 'notification:read-all' },
  acquireNotificationSocket: () => ({ socket: { on: () => {}, off: () => {} }, release: () => {} }),
}))

vi.mock('../services/notificationService', () => ({
  getNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0, total: 0, page: 1, limit: 10, totalPages: 0 }),
  getUnreadCount: vi.fn().mockResolvedValue({ unreadCount: 0 }),
  markNotificationRead: vi.fn().mockResolvedValue({}),
  markAllNotificationsRead: vi.fn().mockResolvedValue({}),
}))

const REJECTION_BODY = {
  message: 'Dữ liệu không hợp lệ.',
  errors: [
    { field: 'password', message: 'Mật khẩu phải có ít nhất một chữ hoa.' },
    { field: 'password', message: 'Mật khẩu phải có ít nhất một chữ số.' },
    { field: 'phone', message: 'Số điện thoại không hợp lệ.' },
  ],
}

function mockFetch(handler) {
  const fetchMock = vi.fn(handler)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function openRegisterForm() {
  vi.spyOn(bookService, 'getAll').mockResolvedValue({ books: [], total: 0, page: 1, limit: 8, totalPages: 1 })
  vi.spyOn(categoryService, 'getPublicAll').mockResolvedValue([])
  render(<Provider store={store}><App /></Provider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Đăng ký' }))
}

async function fillRegisterForm({ phone = '0123456789' } = {}) {
  await userEvent.type(screen.getByLabelText('Họ và tên'), 'Nguyen Van A')
  await userEvent.type(screen.getByLabelText('Username'), 'nguyenvippro')
  await userEvent.type(screen.getByLabelText('Số điện thoại'), phone)
  await userEvent.type(screen.getByLabelText('Địa chỉ'), 'Thu Duc, TP.HCM')
  await userEvent.type(screen.getByLabelText('Email'), 'nguyenkodungaI@gmail.com')
  await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Test1234')
  await userEvent.type(screen.getByLabelText('Xác nhận mật khẩu'), 'Test1234')
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, document.title, '/')
})

describe('Auth form field level errors', () => {
  beforeEach(() => {
    window.history.replaceState({}, document.title, '/?tab=account')
  })

  it('prints every rejected rule under its own field instead of one generic banner', async () => {
    mockFetch(async (url) => {
      if (String(url).endsWith('/auth/register')) {
        return { ok: false, status: 400, json: async () => REJECTION_BODY }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })

    await openRegisterForm()
    expect(screen.getByText('Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số.')).toBeInTheDocument()
    await fillRegisterForm()
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))

    const passwordField = screen.getByLabelText('Mật khẩu').closest('.auth-field')
    await waitFor(() => {
      expect(within(passwordField).getByText('Mật khẩu phải có ít nhất một chữ hoa.')).toBeInTheDocument()
    })
    expect(within(passwordField).getByText('Mật khẩu phải có ít nhất một chữ số.')).toBeInTheDocument()
    expect(within(screen.getByLabelText('Số điện thoại').closest('.auth-field'))
      .getByText('Số điện thoại không hợp lệ.')).toBeInTheDocument()

    expect(screen.queryByText('Dữ liệu không hợp lệ.')).not.toBeInTheDocument()
    expect(screen.queryByText(/trường thông tin chưa hợp lệ/)).not.toBeInTheDocument()
    expect(passwordField).toHaveClass('invalid')
    expect(screen.getByLabelText('Mật khẩu')).toHaveAccessibleName('Mật khẩu')
  })

  it('clears the hint for a field as soon as the user edits it', async () => {
    mockFetch(async () => ({ ok: false, status: 400, json: async () => REJECTION_BODY }))

    await openRegisterForm()
    await fillRegisterForm()
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))
    await waitFor(() => expect(screen.getByText('Số điện thoại không hợp lệ.')).toBeInTheDocument())

    await userEvent.clear(screen.getByLabelText('Số điện thoại'))
    await userEvent.type(screen.getByLabelText('Số điện thoại'), '0987654321')

    expect(screen.queryByText('Số điện thoại không hợp lệ.')).not.toBeInTheDocument()
    expect(screen.getByText('Mật khẩu phải có ít nhất một chữ hoa.')).toBeInTheDocument()
  })

  it('keeps the server message for rejections without field errors', async () => {
    mockFetch(async () => ({
      ok: false,
      status: 409,
      json: async () => ({ message: 'Email này đã được đăng ký.' }),
    }))

    await openRegisterForm()
    await fillRegisterForm()
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))

    expect(await screen.findByText('Email này đã được đăng ký.')).toBeInTheDocument()
    expect(screen.queryByText(/trường thông tin chưa hợp lệ/)).not.toBeInTheDocument()
  })
})
