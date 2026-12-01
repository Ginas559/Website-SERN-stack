# Kế Hoạch Kiểm Thử Phần Mềm (Test Plan) — SERN Bookstore

## 1. Mục tiêu kiểm thử
Tài liệu này định nghĩa chiến lược, phạm vi, công cụ và tiêu chuẩn chất lượng kiểm thử cho hệ thống **Website Bán Sách (SERN Stack: SQL Server, Express, React, Node.js)**:
- Triển khai đầy đủ **5 tầng kiểm thử** (Unit, Integration, API, UI/Component Flow và Phi chức năng/Security).
- Đảm bảo độ phủ dòng lệnh (Line/Statement Coverage) của các mô-đun cốt lõi đạt **≥ 70%** kèm báo cáo `c8` và `vitest --coverage`.
- Duy trì tỉ lệ test case tự động hóa **≥ 70%** và **100% test pass** trên pipeline CI (`.github/workflows/ci.yml`).
- Đảm bảo **0 defect mức Critical/Blocker** còn tồn tại trước khi bàn giao/báo cáo; mọi lỗi đều được quản lý theo vòng đời và có Regression Test bảo vệ.
- Bộ test case truy vết được tới **Acceptance Criteria (AC)** của từng tính năng, bao phủ cả **ca dương (Positive)**, **ca âm (Negative)** và **ca biên (Boundary)**.

---

## 2. Phạm vi & Kiến trúc 5 Tầng Kiểm Thử

| Tầng | Mục tiêu kiểm thử | Công cụ | Thư mục / Lệnh chạy |
| :--- | :--- | :--- | :--- |
| **1. Unit Test (BE & FE)** | Kiểm tra logic nghiệp vụ độc lập: tính giá, ngưỡng freeship, VNPAY HMAC SHA-512, validate mã giảm giá, auth/JWT, giỏ hàng, Redux `cartSlice`, `pricing` utils | Node.js `node --test`, `assert/strict`, `Vitest` | `server/test/unit/*.test.js` (`npm run test:unit`), `client/src/test/pricing.test.js`, `cartSlice.test.js` |
| **2. Integration Test (BE)** | Kiểm tra phối hợp nhiều lớp: `authMiddleware` (`protect`, `optionalAuth`, `restrictTo`) + `jwt` + `rateLimitMiddleware`; `orderService.createOrderFromCart` + `cartModel` + `ghnService` | Node.js `node --test` + Stub Manager | `server/test/integration/*.test.js` (`npm run test:integration`) |
| **3. API Test (BE)** | Kiểm tra HTTP contract qua Express `app`: status code (`200`, `400`, `401`, `403`, `404`), validation payload, RBAC phân quyền Admin/Customer | `Supertest` + `node --test` | `server/test/api/*.test.js` (`npm run test:api`) |
| **4. UI / Component Flow (FE)** | Kiểm tra render giao diện, tính giá hiển thị, trạng thái nút bấm khi giỏ hàng rỗng (`disabled`), tương tác người dùng & `localStorage` | `Vitest` + `@testing-library/react` + `@testing-library/user-event` + `jsdom` | `client/src/test/components.test.jsx` (`npm test`) |
| **5. Phi chức năng (NFR Security)** | Kiểm tra bảo mật: chống giả mạo JWT payload/signature, chống leo thang đặc quyền, giới hạn JSON payload `10kb` (`413`), rate limit (`429`), chống giả mạo chữ ký VNPAY, kiểm tra không hardcode secret | `Supertest` + `node --test` | `server/test/nfr/*.test.js` (`npm run test:nfr`) |

---

## 3. Mô-đun cốt lõi đo Coverage (≥ 70%)
- **Backend (`server`)**: `src/utils/**` (`pricing.js`, `jwt.js`, `AppError.js`, `shippingZone.js`), `src/middleware/**` (`authMiddleware.js`, `rateLimitMiddleware.js`, `validateMiddleware.js`, `errorMiddleware.js`), `src/services/authService.js`, `src/services/cartService.js`, `src/services/paymentService.js`, `src/services/discountService.js`.
- **Frontend (`client`)**: `src/components/CartSummary.jsx`, `src/components/EmptyCart.jsx`, `src/components/BookCard.jsx`, `src/store/slices/cartSlice.js`.

---

## 4. Chiến lược Mock & Chạy Offline trên CI
Để bộ test chạy ổn định **100% pass trên GitHub Actions** và máy cá nhân mà không phụ thuộc SQL Server hay Sandbox VNPAY/GHN bên ngoài:
- Tầng Model (`userModel`, `orderModel`, `cartModel`, `discountModel`, `bookModel`) và dịch vụ ngoài (`ghnService`) được stub bằng `createStubManager()` trong `server/test/helpers/testEnv.js` và tự động `restoreAll()` sau mỗi test case.
- Phía Frontend mock `cartService` và `orderService` bằng `vi.spyOn(...)` và `vi.restoreAllMocks()`.

---

## 5. Tiêu chí Nghiệm thu (Exit Criteria)
1. `npm run lint` ở cả `server` và `client` đạt 0 errors.
2. `npm run build` ở `client` thành công.
3. 100% test pass (59/59 automated tests: 47 server + 12 client).
4. Line/Statement coverage mô-đun cốt lõi đạt ≥ 70% ở cả Backend và Frontend.
5. Không còn defect mức Critical/Blocker ở trạng thái Open.
