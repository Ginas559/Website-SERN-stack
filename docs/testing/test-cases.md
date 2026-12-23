# Bộ Test Case & Ma Trận Truy Vết Acceptance Criteria (Traceability Matrix)

> Các Acceptance Criteria (AC) được trích xuất trực tiếp từ mã nguồn và các nhánh tính năng Jira (`KAN-79` đến `KAN-213`) của dự án trên nhánh `dev` sau khi merge đầy đủ.
> - **Tổng số kiểm thử tự động thực thi**: **692** (444 Backend + 248 Frontend) + **5** Manual E2E Exploratory = **697**
> - **Tỉ lệ tự động hóa**: `692 / 697 = 99.28%`
> - **Phân tầng Backend đo trực tiếp bằng `node --test`**: Unit 273 + root 7, Integration 28, API 126, NFR Security 10 = **444**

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
| `TC-UNIT-AUTH-02` | AC-AUTH-02 (Đăng ký tài khoản) | Positive + Negative | Đăng ký thành công (chuẩn hóa email) và chặn trùng email (`409`) | Trả user role `Customer`; trùng ném `AppError 409` | Automated (Pass) |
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
| `TC-UNIT-BRANCH-01..25` | KAN-151..166 (Multi-branch) | Positive + Negative + Boundary | Khóa tồn kho chi nhánh (`branch-inventory-lock`), kiểm tra xóa chi nhánh (`branch-service-delete`), danh sách nhân sự (`branch-staff-roster`), audit chi nhánh (`branch-audit-log`), validate đơn theo chi nhánh (`order-branch-validation`, `order-model-branch`) | Đảm bảo invariant đa chi nhánh và transaction rollback | Automated (Pass) |
| `TC-UNIT-STAFF-01..15` | KAN-154..167 (Manager & Employee) | Positive + Negative | Phạm vi chi nhánh theo DB (`user-model-manager-staff`, `user-service-manager-staff`, `user-model-staff-scope`, `user-model-pending`), xử lý đơn nhân viên (`employee-order-service`) và cờ bit phân công (`order-assignment-bit-flags`, `order-assignment-terminal-status`) | Cô lập nhân sự & đơn hàng đúng chi nhánh, xử lý BIT SQL Server | Automated (Pass) |
| `TC-UNIT-SHIPKM-01..06` | PR #136, KAN-176 (Ship nội thành km) | Positive + Negative + Boundary | Tính phí theo `perKmFee` từ policy, kiểm tra 10km × 6.000đ và 39,9km × 3.000đ, sàn 15.000đ, Haversine và khu vực HCM (`shipping-distance.test.js`) | Rate dương hợp lệ; phí không bị giới hạn tối đa | Automated (Pass) |
| `TC-UNIT-FS-01..04` | KAN-174 (Flash Sale Service & Model) | Positive + Negative + Boundary | Validate tên, `%` `[1..100]`, `bookIds` không trùng, khung giờ `endsAt > startsAt`, sách tồn tại, trùng lịch overlap và `changeStatus` (`flash-sale-service.test.js`, `flash-sale-model.test.js`) | Chặn dữ liệu sai (`400`/`404`/`409`), tạo/cập nhật đúng | Automated (Pass) |
| `TC-UNIT-POL-01..04` | Store Policy Service | Positive + Negative + Boundary | Cache TTL 30s, đọc lại policy mới nhất, từ chối DB/rate lỗi, validate `perKmFee` và kiểm tra optimistic concurrency giữa các policy (`store-policy-service.test.js`) | Không fallback rate khi thiếu/lỗi; chỉ chấp nhận số nguyên `1..1.000.000` | Automated (Pass) |
| `TC-UNIT-BOOT-01..03` | KAN-170 (Bootstrap Initial Admin) | Positive + Negative + Boundary | Chuẩn hóa env `BOOTSTRAP_ADMIN_*`, kiểm tra đủ 4 biến DB, idempotent skip khi đã có 1 Admin verified và rollback khi bất thường (`bootstrap-admin.test.js`) | Không tạo trùng Admin, chặn env yếu/sai | Automated (Pass) |
| `TC-UNIT-RATE-01..05` | Auth Rate Limit (`server/test/authRateLimit.test.js`) | Positive + Negative | Route miễn trừ rate limit được giữ nguyên; middleware đổi mật khẩu chạy sau `protect` + validation; scope & ngưỡng giới hạn tập trung một chỗ; migration bảng login attempt có khóa ghép unique + index hết hạn; luồng resend/verify OTP không broken khi refactor | Không lộ route chặn nhầm; anti-brute-force lưu DB đúng ràng buộc | Automated (Pass) |
| `TC-UNIT-OTP-01..02` | Email OTP (`server/test/emailOtp.test.js`) | Positive + Negative | OTP mail sinh ra là chuỗi số đúng 6 chữ số; hash OTP keyed theo từng user và so sánh an toàn (constant-time) | Không OTP yếu; không so sánh hash thô thường | Automated (Pass) |
| `TC-UNIT-CHAT-01..49` | KAN-185/189/197 (Chat Core) | Positive + Negative + Boundary | Phân quyền cuộc hội thoại (branch/direct), dedup message theo UUID idempotent, read receipt, validate nội dung và ảnh đính kèm chat (`chatService` 21, `chatModel` 10, `chatImageService` 14, `chatApplicationService` 4) | Message trùng không nhân đôi; sai quyền bị chặn; realtime publish chỉ bắn khi commit thật | Automated (Pass) |
| `TC-UNIT-CHATNOTIF-01..13` | KAN-196/200 (Chat Notification Routing) | Positive + Negative | Định tuyến người nhận: khách nhắn vào hội thoại nhánh → Employee của nhánh, staff trả lời → khách, direct → đối phương; không bao giờ notify Shipper; tin nhắn chỉ-ảnh cũng phải notify (`chatNotificationRecipients.test.js`) | Đúng tập recipient theo vai trò, cả với image-only message | Automated (Pass) |
| `TC-UNIT-NOTIF-01..22` | KAN-196 (Notification Service) | Positive + Negative + Boundary | `notifySafe`: lưu notification hợp lệ + publish realtime, bỏ qua type/category sai hoặc payload rỗng, dedupe theo key, fail-safe khi model hoặc socket lỗi (`notificationService.test.js`) | Lỗi notification không làm hỏng luồng nghiệp vụ | Automated (Pass) |
| `TC-UNIT-COMM-01..17` | KAN-202 (Community Service) | Positive + Negative | `listPosts` chặn `scope=mine` không đăng nhập, sort/topic/pagination sai; highlight trả đủ 6 topic kể cả rỗng; hồ sơ thành viên 404 khi không tồn tại; `createPost` chặn topic sai/nội dung rỗng/quá dài/trước khi đụng Cloudinary; `updatePost` giữ hoặc xóa ảnh theo `removeImage`; `deletePost`/`deleteComment` chỉ owner + Admin; like và comment validate trước khi ghi (`communityService.test.js`) | Đúng phân quyền owner/Admin, không gọi Cloudinary khi payload vi phạm | Automated (Pass) |
| `TC-UNIT-IMG-01..13` | KAN-180 (Cloudinary & Upload Middleware) | Positive + Negative + Boundary | `cloudinary-service` (9): upload/xóa asset, resource type, xử lý lỗi SDK; `image-upload-middleware` (4): chặn MIME giả, file vượt trần dung lượng | Only ảnh thật được nhận; lỗi Cloudinary không làm sập request | Automated (Pass) |
| `TC-UNIT-BOOKVAL-01..25` | KAN-205/209 (Book Validation) | Positive + Negative + Boundary | Validate số/thuộc tính số dạng chuỗi, publication date khớp năm chọn, chuẩn hóa thông báo lỗi, loại bỏ `purchase_price` khỏi luồng create/update, snapshot create không re-query (`book-validation.test.js`) | Lỗi validation về đúng một thông điệp chuẩn; không còn field giá vốn | Automated (Pass) |
| `TC-UNIT-KAN204-01..07` | KAN-204 (Shipper Branch Info & Distance) | Positive + Negative | Shipper assignments luôn trả thông tin chi nhánh của đơn (kể cả khi rỗng); khoảng cách nội thành tính từ đúng chi nhánh, cache key tách theo chi nhánh (`kan204-shipper-branch-distance.test.js`) | Không lấy nhầm origin SHOP_ORIG cứng cho đơn ở nhánh khác | Automated (Pass) |
| `TC-UNIT-ORDSNAP-01..02` | KAN-199 (Shipper Assignment Transaction) | Positive + Negative | Đọc shipper + order tuần tự trên cùng một transaction; chặn `409` và rollback khi hai bên khác chi nhánh (`order-assignment-sequential-snapshot.test.js`) | Không phân công_cross-branch, transaction sạch khi lỗi | Automated (Pass) |
| `TC-UNIT-STATCACHE-01..03` | KAN-192 (Statistics TTL Cache) | Positive + Boundary | TTL cache dùng chung: miss→hit→hạn; `getOverview` cache theo `branchId`, invalidate khi đơn tạo mới hoặc đổi trạng thái (`statistics-cache.test.js`) | Số liệu không stale quá TTL, tự xóa cache khi có biến động đơn | Automated (Pass) |
| `TC-UNIT-NEWEST-01..02` | KAN-213 (Newest-First Listing) | Positive | Category và Branch (cả active lẫn deleted) sắp xếp theo thời gian tạo rồi đến id, không theo tên (`newest-first-listing.test.js`) | Mục mới tạo xuất hiện đầu danh sách | Automated (Pass) |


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
| `TC-INT-GHN-01..10` | PR #118, KAN-164..165 (GHN Rollback & Concurrency) | Positive + Negative + Boundary | Chống tạo trùng đơn GHN đồng thời (`ghn-concurrent-create`), hủy vận đơn bù trừ khi SQL rollback và hoàn tồn kho đúng chi nhánh khi hủy đơn (`order-ghn-rollback`) | Không rò rỉ vận đơn GHN, tồn kho chi nhánh khớp giao dịch | Automated (Pass) |
| `TC-INT-ORD-PROMO-01` | PR #123 (Shipping + Product Vouchers) | Positive | Đặt đơn áp đồng thời mã giảm hàng và mã giảm phí ship (`order-shipping-promotion`) | Tách riêng 2 voucher, COD & phí GHN chính xác | Automated (Pass) |
| `TC-INT-SHIPKM-01..08` | PR #136, KAN-176 (Internal Distance Quote) | Positive + Boundary | Báo giá nội thành theo rate policy hiện hành (1.7km sàn, 7.2km giữa, 10km rate mới, 14.2km trên 40.000đ, freeship); thiếu rate bị từ chối và GHN không dùng policy nội thành (`shipping-internal-distance`) | Trả phí đúng rate/sàn/freeship, không áp mức trần và không ảnh hưởng GHN | Automated (Pass) |
| `TC-INT-XFEAT-01..03` | Cross-feature Post-Merge Checkout | Positive + Negative + Boundary | Đặt đơn kết hợp cùng lúc **Multi-branch + Flash Sale + Product Voucher + Shipping Voucher + Ship nội thành HCM**; chặn `409` khi Flash Sale hết hạn; rollback khi chi nhánh bị tắt giữa chừng (`order-cross-feature-flow`) | Snapshot giá đúng, không âm phí ship, khấu trừ đúng chi nhánh hoặc rollback sạch | Automated (Pass) |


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
| `TC-API-STAFF-01..04` | KAN-154..163 (Admin & Manager Staff API) | Positive + Negative | Admin tạo 3 role nhân sự, chặn role trái phép/chi nhánh không hợp lệ (`admin-staff-users`); Manager xem danh sách nhân sự theo DB scope (`manager-staff-users`) | `200`/`201` khi hợp lệ; `400`/`403` khi sai quyền hoặc sai nhánh | Automated (Pass) |
| `TC-API-EMP-01..02` | KAN-167 (Employee Orders API) | Positive + Negative | Nhân viên chỉ xem/cập nhật đơn thuộc chi nhánh từ JWT, bỏ qua `branchId` client truyền (`employee-orders`) | `200` đúng chi nhánh, không lộ đơn chi nhánh khác | Automated (Pass) |
| `TC-API-BRANCH-01..02` | KAN-152, KAN-169 (Branches API) | Positive + Negative | Public `GET /api/branches`, Admin `POST /api/admin/branches` kiểm tra RBAC & regex mã chi nhánh (`branches-flashsales-shipping`) | `200`/`201`, chặn non-Admin `403`, payload sai `400` | Automated (Pass) |
| `TC-API-FS-01` | KAN-174 (Flash Sales API) | Positive + Negative | `/api/admin/flash-sales` GET/POST/PATCH status kiểm tra RBAC, `%` giảm, ISO8601 và trùng lịch (`branches-flashsales-shipping`, `endpoints`) | `200`/`400`/`403`/`409` đúng hợp đồng API | Automated (Pass) |
| `TC-API-SHIP-01`, `TC-API-POL-01..02` | PR #136, Store Policy API | Positive + Negative | `POST /api/shipping/calculate-fee`; `GET/PUT /api/admin/store-policies/shipping` trả/cập nhật `perKmFee`, kiểm tra rate và phân quyền Admin (`branches-flashsales-shipping`) | `200` khi hợp lệ, `400` khi rate sai, `403` khi non-Admin | Automated (Pass) |
| `TC-API-CHAT-01..13` | KAN-185/189 (Chat REST API) | Positive + Negative | Yêu cầu xác thực và chặn Shipper trên endpoint chat; khách chỉ mở hội thoại nhánh với user ID lấy từ token; validate target ID của direct conversation từ auth; chặn nội dung sai và UUID idempotency trước khi chạm service; người gửi/trạng thái đọc luôn lấy từ token (`chat.test.js`) | `401`/`403` đúng RBAC; không thể mạo danh người gửi qua body | Automated (Pass) |
| `TC-API-SOCKBOOT-01..23` | KAN-186/188/190 (Socket.IO Bootstrap) | Positive + Negative + Boundary | Bootstrap Socket.IO trên HTTP server dùng chung: Express health endpoint vẫn sống, CORS trả đúng origin cấu hình, cho phép polling không có `Origin`, handshake hợp lệ cho cả 5 vai trò, chặn token sai/hết hạn (`chatSocketBootstrap.test.js`) | Socket hoạt động song song REST trên cùng cổng; chỉ token hợp lệ mới nối được | Automated (Pass) |
| `TC-API-SOCKROOM-01..24` | KAN-187/188 (Socket.IO Room Authorization) | Positive + Negative | Customer chỉ join hội thoại được ủy quyền theo danh tính từ DB; Employee dùng bối cảnh nhánh hiện tại; Manager/Admin đi qua kết quả ủy quyền của ChatService; từ chối payload giả mạo/sai định dạng và nội dung message không hợp lệ bằng `INVALID_PAYLOAD` trước khi gọi service (`chatSocketRooms.test.js`) | Không join được phòng của người khác dù spoof payload | Automated (Pass) |
| `TC-API-COMM-01..13` | KAN-202 (Community API) | Positive + Negative | Feed và highlight công khai trả đúng envelope; `scope=mine` đòi token; tạo bài cần xác thực; nhận multipart và đẩy buffer ảnh lên Cloudinary; chặn file ảnh giả mạo nhãn MIME ngay ở middleware upload (`community.test.js`) | `200` public, `401` khi thiếu token, `400` khi ảnh mạo danh | Automated (Pass) |
| `TC-API-NOTIF-01..04` | KAN-196 (Notification API) | Positive + Negative | Mọi endpoint notification yêu cầu xác thực; role Shipper bị chặn hoàn toàn; các role còn lại chỉ đọc/xóa dữ liệu của chính user xác thực (`notifications.test.js`) | `401`/`403` đúng RBAC, không lộ notification cross-user | Automated (Pass) |
| `TC-API-ROLE-01..20` | KAN-203 (Role-Scoped Admin API) | Positive + Negative | Ma trận role-scoped cho Manager/Employee/Customer/Shipper: thống kê của Manager bị ép về đúng nhánh của mình bất kể `branchId` client gửi lên; `GET /api/admin/branches` chỉ trả nhánh của Manager; truy cập nhánh khác trả `403`, nhánh mình `200`; đọc/ghi inventory giới hạn theo nhánh (`roleScopedAdmin.test.js`) | Không đường vòng vượt nhánh qua query param | Automated (Pass) |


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
| `TC-NFR-SEC-06` | AC-SEC-06 (RBAC 5 vai trò) | Negative | Ma trận chặn `Customer`, `Shipper`, `Employee`, `Manager` gọi 4 route đặc quyền `Admin` (`/branches`, `/flash-sales`, `/store-policies/shipping`, `/audit-logs`) | Toàn bộ trả `403 Forbidden` | Automated (Pass) |
| `TC-NFR-SEC-07` | AC-SEC-07 (Cross-branch IDOR) | Negative | `Manager` (`/api/users/staff?branchId=999`) và `Employee` (`/api/orders/staff?branchId=999`) truyền `branchId` giả mạo | Bỏ qua `branchId` client, chỉ truy vấn theo JWT user ID | Automated (Pass) |
| `TC-NFR-SEC-08` | AC-SEC-08 (PR #119 VNPAY Open Redirect) | Negative | Gửi `returnUrl` domain lạ, chứa credential hoặc `javascript:` vào `generatePaymentUrl` | Ném `AppError 400` | Automated (Pass) |
| `TC-NFR-SEC-09` | AC-SEC-09 (Checkout Price Tampering) | Negative | Gửi `POST /api/orders` với `expectedUnitPrice` âm/giả mạo | Chặn `400` trước khi chạm `orderService` | Automated (Pass) |
| `TC-NFR-SEC-10` | AC-SEC-10 (KAN-170 Bootstrap Hygiene) | Positive | Kiểm tra tĩnh `bootstrapAdmin.js` đọc credential từ `process.env.BOOTSTRAP_ADMIN_*`, không hardcode mật khẩu | Không có secret tĩnh trong mã nguồn | Automated (Pass) |


---

## 5. Tầng Unit & UI/Component Flow Test — Frontend (`client/src/test/`)

| ID | Feature / AC | Loại ca | Mô tả kịch bản kiểm thử | Kết quả mong đợi | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-FE-UNIT-01` | AC-FE-01 (Shipping Rule Cache) | Positive | `loadShippingRule` gọi API 1 lần và cache trong TTL | `getShippingRule` được gọi đúng 1 lần | Automated (Pass) |
| `TC-FE-UNIT-02` | AC-FE-02 (Shipping Fallback) | Negative + Boundary | API lỗi hoặc rule âm -> fallback `DEFAULT_SHIPPING_RULE` | `{ freeThreshold: 250000 }` | Automated (Pass) |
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
| `TC-FE-BRANCH-01..32` | KAN-169, PR #133 (Admin Branches & Overview) | Positive + Negative + Boundary | CRUD chi nhánh HCM, tồn kho chi nhánh, lọc doanh thu theo chi nhánh (`adminBranches.test.jsx`) | 32/32 ca pass, giữ đúng filter và chống submit trùng | Automated (Pass) |
| `TC-FE-STAFF-01..08` | KAN-156 (Admin Staff UI) | Positive + Negative | Modal tạo nhân sự từ trang Admin: chặn CCCD sai định dạng, gán đúng role và chi nhánh, phân quyền theo role khi mở modal (`adminStaffAccount.test.jsx`) | Chỉ tạo được nhân sự hợp lệ và đúng quyền | Automated (Pass) |
| `TC-FE-FS-01..11` | KAN-174 (Flash Sale & Guest Cart UI) | Positive + Boundary | Đếm ngược `HH:MM:SS`, bảng quản trị Flash Sale (`flashSale`, 9 ca) và đồng bộ giá sale giỏ khách vãng lai (`guestCartFlashSale`, 2 ca) | Hiển thị giá sale & đồng bộ đúng từ server | Automated (Pass) |
| `TC-FE-PROMO-01..31` | PR #123, #121, #131 (Checkout/Search/BuyNow) | Positive + Negative | Áp đồng thời 2 voucher (`checkoutPromotions`, 5 ca), cấu hình voucher ship (`adminShippingPromotion`, 1 ca), chi tiết đơn admin (`adminOrderTable`, 9 ca), tìm kiếm nhanh (`appQuickSearch`, 2 ca), mua ngay (`appBuyNow`, 3 ca), điều hướng (`navigationHistory`, 11 ca) | Toàn bộ luồng thương mại điện tử hoạt động đồng bộ | Automated (Pass) |
| `TC-FE-POL-01..03` | Store Policy UI (`AdminShippingPolicyCard`) | Positive + Boundary | Tải chính sách ship, cảnh báo rủi ro cao khi phí `0đ` kèm modal xác nhận, lưu thay đổi hợp lệ (`adminShippingPolicyCard.test.jsx`) | Hiển thị cảnh báo đúng và gọi `updateAdminShippingPolicy` | Automated (Pass) |
| `TC-FE-SHIPPER-01..04` | Shipper UI (`ShipperAssignments`) | Positive + Negative | Tải danh sách phân công, lọc trạng thái `Đang giao`, xác nhận nhận đơn, luồng phân công theo chi nhánh đơn (`shipperAssignments.test.jsx`, 4 ca) | Gọi đúng `getAssignments` và `acceptAssignment` | Automated (Pass) |
| `TC-FE-ORDHIST-01` | Customer Order History Flash Sale | Positive | Hiển thị đơn VNPAY `Đã thanh toán` kèm snapshot Flash Sale và tách 2 voucher (`orderHistoryFlashSale.test.jsx`) | Hiển thị đủ thông tin giảm giá & tổng thanh toán | Automated (Pass) |
| `TC-FE-CHAT-01..50` | KAN-185..197 (Chat UI) | Positive + Negative | `chatService` (5 ca) và `chatSocket` (5 ca) gọi đúng REST/Socket API; `ChatWorkspace` soạn và gửi ảnh (8 ca), tích hợp Socket.IO nhận message/read receipt realtime (17 ca), trang chat khách hàng (15 ca) | Retry giữ nguyên `clientMessageId`, không lộ thất bại trễ sau khi đổi hội thoại | Automated (Pass) |
| `TC-FE-NOTIF-01..30` | KAN-196 (Notification UI) | Positive + Negative + Boundary | `NotificationBell` chỉ hiển thị với role được phép + popover danh sách (14 ca), `notificationSlice` realtime reducers và async thunks (15 ca), lease socket realtime dùng chung (1 ca) | Chuông/khoảng đọc đúng state realtime, role bị ẩn không render | Automated (Pass) |
| `TC-FE-COMM-01..26` | KAN-195/202 (Community & Avatar) | Positive + Negative | Trang Community feed/tag/highlight (`communityPage`, 7 ca), `communityService` (9 ca), component Avatar dùng chung (`avatar` 4 ca, `adminUserAvatar` 4 ca, avatar trong review sách 2 ca) | Feed render đúng, avatar kế thống nhất trên mọi trang | Automated (Pass) |
| `TC-FE-ROLE-01..15` | KAN-203 (Role-Scoped UI) | Positive + Negative | `AdminDashboard` phân nhánh nội dung theo role (5 ca), shopping permission helper + route gating chặn role ngoài Admin khỏi trang admin (10 ca) | Manager/Employee/Customer/Shipper không thấy hoặc vào được route Admin | Automated (Pass) |
| `TC-FE-HOME-01..06` | KAN-212 (HomePage) | Positive + Boundary | Trang HomePage kiểu tạp chí (highlight, shelf, community teaser), mặc định route `/` trỏ về HomePage, điều hướng từ header (`homePage.test.jsx`, 6 ca) | Render đủ section với dữ liệu mock, route mặc định đúng | Automated (Pass) |
| `TC-FE-UPLOAD-01..09` | KAN-180/209 (Upload & Error UI) | Positive + Negative | Helper upload ảnh + chọn ảnh trong `AdminCategoryModal` (`imageUpload`, 5 ca), luồng lỗi thunk sách hiển thị thông báo chuẩn hóa (`bookErrorHandling`, 4 ca) | File sai bị chặn ngay trên UI; lỗi validation hiển thị đúng thông điệp | Automated (Pass) |


---

## 6. Kiểm thử Thủ công (Manual E2E Exploratory — 5 ca)

| ID | Feature / AC | Mô tả kiểm thử thủ công | Trạng thái |
| :--- | :--- | :--- | :--- |
| `TC-MAN-01` | KAN-104 VNPAY Sandbox E2E | Thanh toán đơn thật trên trình duyệt qua VNPAY Sandbox và kiểm tra redirect về `PaymentResult` | Manual (Pass) |
| `TC-MAN-02` | KAN-130 GHN Sandbox Fee | Chọn Tỉnh/Quận/Phường trên `CheckoutPage` và đối chiếu phí ship trả về từ API GHN | Manual (Pass) |
| `TC-MAN-03` | KAN-131 Shipper Flow | Đăng nhập tài khoản Shipper, nhận đơn và cập nhật trạng thái giao hàng trên UI | Manual (Pass) |
| `TC-MAN-04` | KAN-124 Admin Dashboard Charts | Kiểm tra biểu đồ doanh thu/sách hiển thị responsive trên màn hình Desktop & Mobile | Manual (Pass) |
| `TC-MAN-05` | Email Reset Password | Gửi yêu cầu quên mật khẩu và kiểm tra nhận email chứa token qua SMTP | Manual (Pass) |
