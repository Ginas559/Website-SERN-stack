# Kế Hoạch Kiểm Thử Phần Mềm (Test Plan) — SERN Bookstore

## 1. Mục tiêu kiểm thử

Tài liệu định nghĩa chiến lược, phạm vi, công cụ và tiêu chuẩn chất lượng cho Website Bán Sách (SERN Stack: SQL Server, Express, React, Node.js).

- Triển khai 5 tầng kiểm thử: Unit, Integration, API, UI/Component Flow và Phi chức năng/Security.
- Mục tiêu độ phủ dòng lệnh của mô-đun cốt lõi: tối thiểu 70%; kết quả thực tế được ghi trong Execution Evidence.
- Tỷ lệ tự động hóa tối thiểu 70% và test pass 100% trên CI.
- Không còn defect Critical/Blocker trước khi bàn giao.
- Test case truy vết được tới Acceptance Criteria, gồm Positive, Negative và Boundary.

## 2. Phạm vi và kiến trúc 5 tầng

| Tầng | Mục tiêu | Công cụ | Phạm vi / lệnh chạy |
| :--- | :--- | :--- | :--- |
| **1. Unit (BE & FE)** | Kiểm tra logic độc lập: pricing, auth/JWT, giỏ hàng, khuyến mãi và audit snapshot/redaction | Node.js `node --test`, Vitest | `server/test/unit/*.test.js`; `client/src/test/pricing.test.js`, `cartSlice.test.js` |
| **2. Integration (BE)** | Kiểm tra phối hợp middleware, JWT, rate limit, order/cart và transaction audit | Node.js `node --test` + stub manager | `server/test/integration/*.test.js` |
| **3. API (BE)** | Kiểm tra HTTP contract, validation, RBAC Admin/Customer và Audit Log: phân trang, filter, date range | Supertest + Node.js test | `server/test/api/*.test.js` |
| **4. UI / Component Flow (FE)** | Kiểm tra giao diện, tương tác, localStorage và Admin Audit Log: tab, bảng, filter, pagination, loading/empty/error, snapshot | Vitest + Testing Library + jsdom | `client/src/test/*.test.*` |
| **5. NFR / Security** | Kiểm tra JWT/RBAC, payload limit, rate limit, VNPAY hash, không hardcode secret; audit redaction, snapshot limit, parameterized SQL và rollback | Supertest + Node.js test | `server/test/nfr/*.test.js`, audit unit/security cases |

## 3. Mô-đun cốt lõi đo coverage

- **Backend**: `src/utils/**`, `src/middleware/**`, `src/services/authService.js`, `cartService.js`, `paymentService.js`, `discountService.js` và các mô-đun ghi nhận thay đổi liên quan.
- **Frontend**: `CartSummary.jsx`, `EmptyCart.jsx`, `BookCard.jsx`, `cartSlice.js` và các component quản trị liên quan.

## 4. Chiến lược mock và chạy offline

- Model backend và dịch vụ ngoài được stub bằng `createStubManager()` trong `server/test/helpers/testEnv.js`.
- Frontend mock service bằng `vi.spyOn()` và khôi phục mock sau mỗi test.
- Migration/integration dùng cấu hình môi trường của project; không ghi secret vào repository.

## 5. Tiêu chí nghiệm thu

1. `npm run lint` ở server và client không có lỗi.
2. `npm run build` ở client thành công.
3. 100% test tự động pass: 57 backend + 15 frontend = 72 test.
4. Coverage mô-đun cốt lõi đạt tối thiểu 70%.
5. Toàn bộ migration ở trạng thái applied, không còn migration pending.
6. Không còn defect Critical/Blocker đang mở.
