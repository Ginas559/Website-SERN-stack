# Kế Hoạch Kiểm Thử Phần Mềm (Test Plan) — SERN Bookstore

## 1. Mục tiêu kiểm thử

Tài liệu định nghĩa chiến lược, phạm vi, công cụ và tiêu chuẩn chất lượng cho Website Bán Sách (SERN Stack: SQL Server, Express, React, Node.js).

- Triển khai 5 tầng kiểm thử: Unit, Integration, API, UI/Component Flow và Phi chức năng/Security.
- Phạm vi chức năng truy vết trực tiếp theo **32 User Story (`US-01–US-32`)** trong báo cáo TLCN.
- Mục tiêu độ phủ dòng lệnh của mô-đun cốt lõi: tối thiểu 70%; kết quả thực tế được ghi trong Execution Evidence.
- Tỷ lệ tự động hóa tối thiểu 70% và test pass 100% trên CI.
- Không còn defect Critical/Blocker trước khi bàn giao.
- Test case truy vết được tới Acceptance Criteria, gồm Positive, Negative và Boundary.

## 2. Phạm vi và kiến trúc 5 tầng

| Tầng | Mục tiêu | Công cụ | Phạm vi / lệnh chạy |
| :--- | :--- | :--- | :--- |
| **1. Unit (BE & FE)** | Kiểm tra logic độc lập: pricing, auth/JWT, giỏ hàng, khuyến mãi, đa chi nhánh (inventory lock/delete/roster), quản lý nhân sự, Flash Sale, chính sách ship, bootstrap Admin và audit snapshot | Node.js `node --test`, Vitest | `server/test/unit/*.test.js` (116 test); `client/src/test/pricing.test.js`, `cartSlice.test.js`, `wishlistSlice.test.js` (10 test) |
| **2. Integration (BE)** | Kiểm tra phối hợp middleware, JWT, rate limit, đặt hàng đa chi nhánh, GHN concurrent/rollback, ship nội thành HCM theo km, Flash Sale, voucher kép và luồng tích hợp chéo sau merge | Node.js `node --test` + stub manager | `server/test/integration/*.test.js` (28 test) |
| **3. API (BE)** | Kiểm tra HTTP contract, validation (gồm bắt buộc `receiverName` khi đặt hàng), RBAC 6 vai trò (Khách vãng lai/Customer/Employee/Manager/Shipper/Admin), chi nhánh, Flash Sale, báo giá ship, store policy, chat, cộng đồng và Audit Log | Supertest + Node.js test | `server/test/api/*.test.js` |
| **4. UI / Component Flow (FE)** | Kiểm tra giao diện, tương tác, localStorage, Admin Branches/Staff/FlashSale/Policy/AuditLog, Manager Staff, Employee Orders, Shipper Assignments, Checkout Promotions và Order History | Vitest + Testing Library + jsdom | `client/src/test/*.test.jsx` (91 test trên 16 file) |
| **5. NFR / Security** | Kiểm tra JWT tampering, ma trận RBAC 6 vai trò (Khách vãng lai/Customer/Employee/Manager/Shipper/Admin), Cross-branch IDOR, payload limit 10KB, VNPAY HMAC & Open Redirect, Checkout Price Tampering, không hardcode secret/bootstrap credential | Supertest + Node.js test | `server/test/nfr/*.test.js` |

## 3. Mô-đun cốt lõi đo coverage

- **Backend**: `src/utils/**`, `src/middleware/**`, `src/services/authService.js`, `cartService.js`, `paymentService.js`, `discountService.js`, `auditLogService.js`, `flashSaleService.js`, `storePolicyService.js`.
- **Frontend**: `CartSummary.jsx`, `EmptyCart.jsx`, `BookCard.jsx`, `AdminFlashSalePanel.jsx`, `AdminShippingPolicyCard.jsx`, `cartSlice.js`, `utils/pricing.js`.

## 4. Chiến lược mock và chạy offline

- Model backend và dịch vụ ngoài được stub bằng `createStubManager()` trong `server/test/helpers/testEnv.js`.
- Frontend mock service bằng `vi.spyOn()` và khôi phục mock sau mỗi test.
- Migration/integration dùng cấu hình môi trường của project; không ghi secret vào repository.

## 5. Tiêu chí nghiệm thu

1. `npm run lint` ở server và client không có lỗi.
2. `npm run build` ở client thành công.
3. 100% test tự động pass: 490 backend (73 suite) + 272 frontend (37 file) = 762 test (nhánh `dev`, commit `90c771b`).
4. Coverage mô-đun cốt lõi đạt tối thiểu 70%.
5. Toàn bộ migration ở trạng thái applied, không còn migration pending.
6. Không còn defect Critical/Blocker đang mở.
