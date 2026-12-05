# Bộ Test Case & Ma Trận Truy Vết Acceptance Criteria (Traceability Matrix)

> Các Acceptance Criteria (AC) được trích xuất trực tiếp từ mã nguồn và các nhánh tính năng Jira (`KAN-79` đến `KAN-131`) của dự án.
> - **Tổng số Test Case**: 77 (72 Automated + 5 Manual E2E Exploratory)
> - **Tỉ lệ tự động hóa**: `72 / 77 = 93.51%`

---

## 1. Tầng Unit Test — Backend (`server/test/unit/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-UNIT-PRICE-01` | AC-PRICING-01 (Tính giá bán) | Positive + Boundary | Tính đơn giá sau giảm `0%`, `15%`, `100%`, giá âm `-5000`, giảm `150%` | Trả về `100000`, `85000`, `0`, `0`, `0` | Automated (Pass) |
| `TC-UNIT-PRICE-02` | AC-PRICING-02 (Ngưỡng Freeship) | Positive + Boundary | Kiểm tra phí ship tại `0`, `249999`, `250000`, `500000` | `0` -> `0đ`; `249999` -> `25000đ`; `≥250000` -> `0đ` | Automated (Pass) |
| `TC-UNIT-PRICE-03` | AC-PRICING-03 (Tổng giỏ hàng) | Positive | Tính tổng tiền & tổng số lượng từ danh sách item được chọn | `subtotal = 230000`, `totalQuantity = 3` | Automated (Pass) |
| `TC-UNIT-PRICE-04` | AC-DISC-01 (Nhận diện Freeship) | Positive + Negative | Kiểm tra `isShippingPromotion` với `freeship50`, `BOOK20`, `null` | `true`, `false`, `false` | Automated (Pass) |
| `TC-UNIT-PRICE-05` | AC-SHIP-01 (KAN-131 Vùng giao) | Positive + Boundary | Kiểm tra `isHoChiMinh`, `isInternalCityHcm`, `resolveShippingZone` | Trả về `INTERNAL_CITY`, `HCM_SUBURBAN`, `OUTSIDE_HCM` | Automated (Pass) |
| `TC-UNIT-PAY-01` | AC-PAY-01 (KAN-103 VNPAY Sign) | Positive | `sortObject` & `buildSignData` sắp xếp key tăng dần và encode space thành `+` | Thứ tự key `['a', 'b']`, chuỗi `a=100&b=hello+world` | Automated (Pass) |
| `TC-UNIT-PAY-02` | AC-PAY-02 (KAN-103 Mã phản hồi) | Positive + Boundary | `getVnpayResponseText` với mã `"00"`, `"24"`, `"UNKNOWN"` | Trả thông điệp tiếng Việt tương ứng & fallback | Automated (Pass) |
| `TC-UNIT-PAY-03` | AC-PAY-03 (KAN-103 HMAC SHA-512) | Positive + Negative | Tạo URL thanh toán, verify chữ ký hợp lệ và phát hiện thay đổi `vnp_Amount` | Hợp lệ -> `true`; sửa số tiền -> `false` | Automated (Pass) |
| `TC-UNIT-PAY-04` | AC-PAY-04 (KAN-103 Tạo URL đơn) | Positive + Negative | Chặn tạo URL khi đơn rỗng, không tồn tại, khác chủ sở hữu, đã trả, đã hủy | Ném `AppError` `400/403/404`; đơn hợp lệ trả URL VNPAY | Automated (Pass) |
| `TC-UNIT-PAY-05` | AC-PAY-05 (KAN-103 Return URL) | Positive + Negative | Xử lý VNPAY return `00` thành công và chặn chữ ký sai | Cập nhật trạng thái `1`; chữ ký sai ném `AppError 400` | Automated (Pass) |
| `TC-UNIT-PAY-06` | AC-PAY-06 (KAN-103 IPN) | Negative + Boundary | Xử lý IPN khi checksum sai (`97`) và đơn đã xác nhận trước đó (`02`) | Trả về đúng `RspCode` chuẩn VNPAY | Automated (Pass) |
| `TC-UNIT-DISC-01` | AC-DISC-02 (KAN-112 Validate KM) | Negative + Boundary | Chặn code rỗng, loại sai, `% > 100`, `value <= 0`, `startDate > expiredAt` | Ném `AppError 400` tương ứng | Automated (Pass) |
| `TC-UNIT-DISC-02` | AC-DISC-03 (KAN-113 Tính giảm giá) | Positive + Boundary | Tính giảm `PERCENT` có trần `maxDiscountValue` và `FIXED` vượt `subtotal` | Bị chặn ở trần `30000` và không vượt quá `subtotal` | Automated (Pass) |
| `TC-UNIT-DISC-03` | AC-DISC-04 (KAN-113 Kiểm tra mã) | Positive + Negative | Chặn mã không tồn tại, chưa đến ngày, hết hạn, hết lượt sử dụng | Ném `AppError 400/404`; mã hợp lệ trả về uppercase | Automated (Pass) |
| `TC-UNIT-DISC-04` | AC-DISC-05 (KAN-114 Áp dụng KM) | Positive + Negative | Chặn đơn chưa đạt giá trị tối thiểu; tính tổng với `BOOK10` và `FREESHIP25` | Tính đúng `discountAmount` và `finalTotal` | Automated (Pass) |
| `TC-UNIT-AUTH-01` | AC-AUTH-01 (JWT Token) | Positive | Tạo và giải mã Access Token & Refresh Token | Payload khớp `id`, `role`, `tokenId` | Automated (Pass) |
| `TC-UNIT-AUTH-02` | AC-AUTH-02 (Đăng ký tài khoản) | Positive + Negative | Đăng ký thành công (chuẩn hóa email) và chặn trùng `username`/`email` (`409`) | Trả user role `Customer`; trùng ném `AppError 409` | Automated (Pass) |
| `TC-UNIT-AUTH-03` | AC-AUTH-03 (Đăng nhập) | Positive + Negative | Chặn sai mật khẩu (`401`), tài khoản bị khóa (`403` + lý do), cấp token hợp lệ | Trả `accessToken` & `refreshToken` khi hợp lệ | Automated (Pass) |
| `TC-UNIT-AUTH-04` | AC-AUTH-04 (Refresh Rotation) | Positive + Negative | Xoay vòng refresh token hợp lệ và chặn token rỗng/sai/đã thu hồi (`401`) | Cấp cặp token mới hoặc ném `401` | Automated (Pass) |
| `TC-UNIT-CART-01` | AC-CART-01 (KAN-88 Validate input) | Negative + Boundary | Chặn `bookId` (`0`, `-3`, `"abc"`) và `quantity` (`0`, `1.5`, `1001`) | Ném `AppError 400` | Automated (Pass) |
| `TC-UNIT-CART-02` | AC-CART-02 (KAN-88 Thêm giỏ hàng) | Positive + Negative | Chặn sách không tồn tại (`404`), hết hàng (`400`), vượt tồn kho; thêm hợp lệ | Tính tổng và miễn phí ship khi `>= 250000` | Automated (Pass) |
| `TC-UNIT-CART-03` | AC-CART-03 (KAN-88 Cập nhật SL) | Positive + Negative | Chặn sách không có trong giỏ (`404`) và cập nhật số lượng hợp lệ | Trả giỏ hàng mới với phí ship `25000` | Automated (Pass) |
| `TC-UNIT-CART-04` | AC-CART-04 (KAN-89 Xóa giỏ hàng) | Positive + Negative | Xóa 1 sách có trong giỏ, chặn xóa sách không có (`404`), và `clearCart` | Giỏ hàng rỗng (`items = []`, `total = 0`) | Automated (Pass) |
| `TC-UNIT-CART-05` | AC-CART-05 (KAN-90 Tổng giỏ hàng) | Positive | `calculateCartSummary` tính tổng tiền gốc, tiền giảm giá và phí ship | `subtotal = 200000`, `discountTotal = 40000`, `finalTotal = 160000`, `shippingFee = 25000` | Automated (Pass) |
| `TC-UNIT-CART-06` | AC-CART-06 (KAN-90 Kiểm tra giỏ) | Positive + Negative | `validateCart` kiểm tra giỏ trống, hết hàng, ngừng kinh doanh, đổi giá | Trả trạng thái `OUT_OF_STOCK`, `DISCONTINUED`, `PRICE_CHANGED` | Automated (Pass) |
| `TC-UNIT-CART-07` | AC-CART-07 (KAN-114 Mã KM giỏ) | Positive + Negative | `applyCoupon` chặn mã rỗng và áp mã `sale20` cho sản phẩm chọn | `couponCode = "SALE20"`, `discountAmount = 20000` | Automated (Pass) |
| `TC-AUDIT-UNIT-01` | AC-AUDIT-01 (Snapshot security) | Negative + Boundary | Sanitize snapshot chứa password/token/OTP và giới hạn 20.000 ký tự | Redact trường nhạy cảm; payload quá lớn bị từ chối | Automated (Pass) |
| `TC-AUDIT-UNIT-02` | AC-AUDIT-02 (No-op/date validation) | Negative | No-op update và date range đảo | Không ghi no-op; date range trả lỗi validation | Automated (Pass) |
| `TC-AUDIT-UNIT-03` | AC-AUDIT-07 (Request context) | Positive | Trích xuất actor, IP và user-agent từ request | Context audit đầy đủ và an toàn | Automated (Pass) |


---

## 2. Tầng Integration Test — Backend (`server/test/integration/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-INT-AUTH-01` | AC-AUTH-05 (Protect Middleware) | Positive + Negative | `protect` xác thực JWT + tra DB trạng thái user (gắn `role`, chặn `401`/`403`) | Cho qua user active; chặn thiếu token/user bị khóa | Automated (Pass) |
| `TC-INT-AUTH-02` | AC-AUTH-06 (Optional Auth) | Positive + Negative | `optionalAuth` cho phép khách vãng lai và gán `req.user = null` nếu token lỗi | Không chặn request | Automated (Pass) |
| `TC-INT-AUTH-03` | AC-AUTH-07 (RBAC `restrictTo`) | Positive + Negative | Chặn `Customer` truy cập tài nguyên `Admin/Shipper` | `Customer` -> `403`; `Admin` -> qua | Automated (Pass) |
| `TC-INT-AUTH-04` | AC-AUTH-08 (Rate Limiter) | Boundary + Negative | Gửi vượt ngưỡng `maxRequests = 2` trong cửa sổ thời gian | Request thứ 3 nhận `429` + header `Retry-After` | Automated (Pass) |
| `TC-INT-ORD-01` | AC-ORD-01 (KAN-98 Validate đơn) | Negative | Chặn `userId` null, tên rỗng, SĐT sai định dạng VN, địa chỉ rỗng, PTTT `BITCOIN` | Ném `AppError 400/401` | Automated (Pass) |
| `TC-INT-ORD-02` | AC-ORD-02 (KAN-99 Tồn kho đơn) | Negative | Chặn giỏ không tồn tại, giỏ rỗng, hoặc đặt vượt tồn kho sách | Ném `AppError 400/404` | Automated (Pass) |
| `TC-INT-ORD-03` | AC-ORD-03 (KAN-130 Đồng bộ phí GHN) | Boundary + Negative | Phát hiện sai lệch `expectedShippingFee` so với phí GHN tính toán | Ném `AppError 409` yêu cầu kiểm tra lại | Automated (Pass) |
| `TC-AUDIT-INT-01` | AC-AUDIT-03 (Transaction integrity) | Negative | Insert audit thất bại trong luồng transaction-aware | Business mutation rollback | Automated (Pass) |


---

## 3. Tầng API Test — Backend (`server/test/api/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-API-01` | AC-SYS-01 (Healthcheck) | Positive | `GET /` và `GET /api/health` | `200 OK`, `{ status: "ok" }` | Automated (Pass) |
| `TC-API-02` | AC-SYS-02 (Fallback 404) | Negative | `GET /api/non-existent-endpoint` | `404 Not Found` | Automated (Pass) |
| `TC-API-03` | AC-AUTH-09 (Express Validator) | Negative | `POST /api/auth/register` & `/login` với email/password sai | `400 Bad Request` | Automated (Pass) |
| `TC-API-04` | AC-AUTH-10 (Protected Routes) | Negative | `GET /api/cart`, `POST /api/orders` không có header `Authorization` | `401 Unauthorized` | Automated (Pass) |
| `TC-API-05` | AC-DISC-06 (Public Discounts) | Positive | `GET /api/discounts` lấy danh sách mã khuyến mãi | `200 OK`, trả về `WELCOME10` | Automated (Pass) |
| `TC-API-06` | AC-RBAC-01 (Admin Discounts API) | Positive + Negative | `GET /api/admin/discounts` bởi `Customer` vs `Admin` | `Customer` -> `403`; `Admin` -> `200` | Automated (Pass) |
| `TC-API-07` | AC-BOOK-01 (KAN-82 Books API) | Negative | `GET /api/books?page=0` & `/api/books/abc` | `400 Bad Request` | Automated (Pass) |
| `TC-API-08` | AC-PAY-07 (KAN-103 VNPAY IPN) | Negative | `GET /api/payment/vnpay/ipn?vnp_SecureHash=invalid` | `200 OK`, `RspCode: "97"` | Automated (Pass) |
| `TC-API-09` | AC-SHIP-02 (KAN-131 Shipper RBAC) | Negative | `Customer` gọi `GET /api/shipper/assignments` | `403 Forbidden` | Automated (Pass) |
| `TC-AUDIT-API-01` | AC-AUDIT-04 (Admin RBAC) | Negative | Customer gọi `GET /api/admin/audit-logs` | `403 Forbidden` | Automated (Pass) |
| `TC-AUDIT-API-02` | AC-AUDIT-05 (Filter/pagination) | Positive + Boundary | Admin lọc action/entity/date và phân trang | `200`, dữ liệu và metadata đúng | Automated (Pass) |
| `TC-AUDIT-API-03` | AC-AUDIT-08 (Date range validation) | Negative | Admin gửi date range đảo | `400` với thông báo validation | Automated (Pass) |


---

## 4. Tầng NFR Security Test — Backend (`server/test/nfr/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-NFR-SEC-01` | AC-SEC-01 (JWT Tampering) | Negative | Sửa payload JWT từ `Customer` thành `Admin` giữ nguyên signature | `401 Unauthorized` | Automated (Pass) |
| `TC-NFR-SEC-02` | AC-SEC-02 (Privilege Escalation) | Negative | `Customer` gọi `GET /api/admin/users` | `403 Forbidden` | Automated (Pass) |
| `TC-NFR-SEC-03` | AC-SEC-03 (Payload Limit 10kb) | Boundary + Negative | Gửi JSON body 15KB tới `/api/auth/login` | `413 Payload Too Large` | Automated (Pass) |
| `TC-NFR-SEC-04` | AC-SEC-04 (VNPAY Hash Integrity) | Negative | Đảo 1 ký tự đầu của `vnp_SecureHash` | `verifyPaymentSignature` trả `false` | Automated (Pass) |
| `TC-NFR-SEC-05` | AC-SEC-05 (Secret Hygiene) | Positive | Kiểm tra `config.js` đọc secret từ `process.env`, không hardcode | Không chứa secret tĩnh | Automated (Pass) |
| `TC-AUDIT-NFR-01` | AC-AUDIT-06 (SQL/security) | Negative | Kiểm tra SQL parameterization và snapshot redaction | Không SQL injection; không lộ credential | Automated (Pass) |


---

## 5. Tầng Unit & UI/Component Flow Test — Frontend (`client/src/test/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-FE-UNIT-01` | AC-FE-01 (Shipping Rule Cache) | Positive | `loadShippingRule` gọi API 1 lần và cache trong TTL | `getShippingRule` được gọi đúng 1 lần | Automated (Pass) |
| `TC-FE-UNIT-02` | AC-FE-02 (Shipping Fallback) | Negative + Boundary | API lỗi hoặc rule âm -> fallback `DEFAULT_SHIPPING_RULE` | `{ freeThreshold: 250000, standardFee: 25000 }` | Automated (Pass) |
| `TC-FE-SLICE-01` | AC-FE-03 (Cart Initial State) | Positive | Kiểm tra state khởi tạo mặc định của `cartSlice` | `items: []`, `total: 0`, `loading: false` | Automated (Pass) |
| `TC-FE-SLICE-02` | AC-FE-04 (Fetch Cart) | Positive | Dispatch `fetchCart` thành công | Cập nhật `items`, `total`, `totalQuantity` | Automated (Pass) |
| `TC-FE-SLICE-03` | AC-FE-05 (Add/Remove Cart) | Positive + Negative | `addToCart.rejected` lưu `error`; `removeFromCart.fulfilled` làm rỗng | `error = "Vượt quá tồn kho"`, sau xóa `items = []` | Automated (Pass) |
| `TC-FE-SLICE-04` | AC-FE-06 (Sync Guest Cart) | Positive | `updateCartItem`, `validateCart`, `clearCart`, `syncGuestCart` | Đồng bộ từ `localStorage` và xóa `guestCart` | Automated (Pass) |
| `TC-FE-SLICE-05` | AC-FE-07 (Cart Error Handling) | Negative | Xử lý `pending` và `rejected` cho các thunk giỏ hàng | `loading = true`, gán đúng `state.error` | Automated (Pass) |
| `TC-FE-UI-01` | AC-FE-UI-01 (KAN-93 CartSummary) | Positive | Hiển thị `"Miễn phí"`, bấm `"Tiến hành đặt hàng"` & `"Tiếp tục xem sách"` | Gọi đúng callback `onCheckout`, `onContinueShopping` | Automated (Pass) |
| `TC-FE-UI-02` | AC-FE-UI-02 (KAN-93 Empty Select) | Boundary | `CartSummary` khi `selectedCount = 0` | Nút `"Tiến hành đặt hàng"` bị `disabled` | Automated (Pass) |
| `TC-FE-UI-03` | AC-FE-UI-03 (KAN-93 EmptyCart) | Positive | Hiển thị `"Giỏ hàng đang trống"` và click `"Tiếp tục mua sắm"` | Gọi callback `onExploreBooks` | Automated (Pass) |
| `TC-FE-UI-04` | AC-FE-UI-04 (KAN-84 BookCard) | Positive | Tính giá giảm `25%` (`150.000 đ`), bấm tim và bấm `"Xem chi tiết"` | Gọi `onToggleFavorite(book, true)` và `onSelectBook(101)` | Automated (Pass) |
| `TC-FE-UI-05` | AC-FE-UI-05 (KAN-94 Guest Wish) | Positive | Guest bấm tim trên `BookCard` | Lưu sách ID `202` vào `localStorage.guestWishlist` | Automated (Pass) |
| `TC-AUDIT-UI-01` | AC-AUDIT-UI-01 (Admin Audit Log) | Positive | Mở tab Nhật ký quản trị và hiển thị row/snapshot | Render đúng style Admin và JSON snapshot | Automated (Pass) |
| `TC-AUDIT-UI-02` | AC-AUDIT-UI-02 (Audit interaction) | Positive + Negative | Chọn filter, chuyển trang, empty/loading/error | Gọi API đúng query và hiển thị trạng thái | Automated (Pass) |
| `TC-AUDIT-UI-03` | AC-AUDIT-UI-03 (Loading and empty state) | Boundary | API trả danh sách rỗng hoặc đang tải | Hiển thị đúng trạng thái, không lỗi layout | Automated (Pass) |


---

## 6. Kiểm thử Thủ công (Manual E2E Exploratory — 5 ca)

| ID | Feature / AC | Mô tả kiểm thử thủ công | Trạng thái |
| :--- | :--- | :--- | :--- |
| `TC-MAN-01` | KAN-104 VNPAY Sandbox E2E | Thanh toán đơn thật trên trình duyệt qua VNPAY Sandbox và kiểm tra redirect về `PaymentResult` | Manual (Pass) |
| `TC-MAN-02` | KAN-130 GHN Sandbox Fee | Chọn Tỉnh/Quận/Phường trên `CheckoutPage` và đối chiếu phí ship trả về từ API GHN | Manual (Pass) |
| `TC-MAN-03` | KAN-131 Shipper Flow | Đăng nhập tài khoản Shipper, nhận đơn và cập nhật trạng thái giao hàng trên UI | Manual (Pass) |
| `TC-MAN-04` | KAN-124 Admin Dashboard Charts | Kiểm tra biểu đồ doanh thu/sách hiển thị responsive trên màn hình Desktop & Mobile | Manual (Pass) |
| `TC-MAN-05` | Email Reset Password | Gửi yêu cầu quên mật khẩu và kiểm tra nhận email chứa token qua SMTP | Manual (Pass) |
