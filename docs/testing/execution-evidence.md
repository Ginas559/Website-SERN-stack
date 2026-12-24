# Bằng Chứng Thực Thi Kiểm Thử (Execution Evidence)

## 1. Tổng hợp kết quả chạy thực tế

| Hạng mục | Lệnh thực thi | Kết quả | Độ phủ (Coverage) | Tệp minh chứng (Log) |
| :--- | :--- | :--- | :---: | :--- |
| **Backend Tests + Coverage** | `npm --prefix server run test:coverage` | **182/182 Pass (100%)** | **75.10% Lines / Stmts**, 77.88% Branch, 84.21% Funcs | [server-test-coverage.txt](evidence/server-test-coverage.txt) |
| **Backend NFR Security** | `npm --prefix server run test:nfr` | **10/10 Pass (100%)** | — | [nfr-security-output.txt](evidence/nfr-security-output.txt) |
| **Backend ESLint** | `npm --prefix server run lint` | **0 Errors** | — | [server-lint-output.txt](evidence/server-lint-output.txt) |
| **Frontend Tests + Coverage** | `npm --prefix client run test:coverage` | **101/101 Pass (100%)** *(19 files)* | **76.60% Lines**, **75.09% Stmts**, 65.11% Branch, 72.86% Funcs | [client-test-coverage.txt](evidence/client-test-coverage.txt) |
| **Frontend ESLint** | `npm --prefix client run lint` | **0 Errors** | — | [client-lint-output.txt](evidence/client-lint-output.txt) |
| **Frontend Production Build** | `npm --prefix client run build` | **Build Success** | — | [client-build-output.txt](evidence/client-build-output.txt) |
| **Browser Admin Discount** | Admin UI Promotions + Audit Log | **PASS**: CREATE/UPDATE/ARCHIVE/RESTORE mã `AUDITUI26` (#62); actor, entity, before/after snapshots verified trên UI | — | Kiểm thử thủ công |
| **Browser Customer Voucher** | Storefront → Cart → Checkout | **PASS**: áp `AUDITUI26`, giảm 15% bị giới hạn 50.000đ; tổng 438.750đ → 388.750đ, freeship | — | Kiểm thử thủ công |
| **Browser Invalid/Minimum Voucher** | Checkout UI | **PASS**: mã không hợp lệ và mã chưa đạt đơn tối thiểu đều hiển thị lỗi inline; tổng tiền giữ nguyên | — | Kiểm thử thủ công |
| **Browser Admin Audit Log** | Admin UI → Audit Log | **PASS**: các mutation Book/Category/Discount/User/Review và Order/Shipper có actor, entity, before/after; bộ lọc action + entity + date, reset và phân trang đã kiểm tra | — | Kiểm thử thủ công |
| **Browser Login Redirect** | Login UI → Storefront | **PASS**: đăng nhập thành công chuyển về trang sách; session vẫn giữ sau refresh | — | Kiểm thử thủ công |
---

## 2. Tổng kết các chỉ số chất lượng kiểm thử

| Hạng mục đo lường | Ngưỡng mục tiêu | Kết quả đạt được | Trạng thái |
| :--- | :---: | :--- | :---: |
| Số tầng kiểm thử đã triển khai | ≥ 4 tầng *(Mức 4: ≥ 2)* | **5 tầng đầy đủ** (Unit: 126, Integration: 28, API: 28, UI/Component: 91, NFR Security: 10) | Đạt Mức 5 |
| Độ phủ dòng lệnh mô-đun cốt lõi | ≥ 70% *(Mức 4: ≥ 50%)* | **75.10% (Backend)** & **76.60% (Frontend)** | Đạt Mức 5 |
| Tỉ lệ test case tự động hóa | ≥ 70% *(Mức 4: ≥ 50%)* | **98.26%** (283/288 test cases) | Đạt Mức 5 |
| Tỉ lệ test pass trên CI | 100% *(Mức 4: ≥ 95%)* | **100%** (283/283 pass, 0 lint errors, build xanh) | Đạt Mức 5 |
| Số defect Critical/Blocker còn tồn | 0 *(Mức 4: ≤ 1)* | **0** (13/13 defect đã Verified kèm commit & Regression Test) | Đạt Mức 5 |
| Truy vết AC + Ca âm & Ca biên | Đầy đủ | Có ma trận truy vết AC (`KAN-79`..`KAN-176`) + đủ Positive/Negative/Boundary | Đạt Mức 5 |
