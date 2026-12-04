# Bằng Chứng Thực Thi Kiểm Thử (Execution Evidence)

## 1. Tổng hợp kết quả chạy thực tế

| Hạng mục | Lệnh thực thi | Kết quả | Độ phủ (Coverage) | Tệp minh chứng (Log) |
| :--- | :--- | :--- | :---: | :--- |
| **Backend Tests + Coverage** | `npm --prefix server run test:coverage` | **57/57 Pass (100%)** | **70.07% Lines / Stmts**, 71.74% Branch, 80.00% Funcs | [server-test-coverage.txt](evidence/server-test-coverage.txt) |
| **Backend NFR Security** | `npm --prefix server run test:nfr` | **5/5 Pass (100%)** | — | [nfr-security-output.txt](evidence/nfr-security-output.txt) |
| **Backend ESLint** | `npm --prefix server run lint` | **0 Errors** | — | [server-lint-output.txt](evidence/server-lint-output.txt) |
| **Frontend Tests + Coverage** | `npm --prefix client run test:coverage` | **15/15 Pass (100%)** | **72.15% Lines**, **71.51% Stmts** | [client-test-coverage.txt](evidence/client-test-coverage.txt) |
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
| Số tầng kiểm thử đã triển khai | ≥ 4 tầng | **5 tầng** (Unit, Integration, API, UI/Component, NFR Security) | Đạt |
| Độ phủ dòng lệnh mô-đun cốt lõi | ≥ 70% | **70.07% (Backend)** & **72.15% (Frontend)** | Đạt |
| Tỉ lệ test case tự động hóa | ≥ 70% | **93.51%** (72/77 test cases) | Đạt |
| Tỉ lệ test pass trên CI | 100% | **100%** (72/72 pass, lint & build xanh) | Đạt |
| Số defect Critical/Blocker còn tồn | 0 | **0** (7/7 defect đã Verified kèm commit & Regression Test) | Đạt |
| Truy vết AC + Ca âm & Ca biên | Đầy đủ | Có ma trận truy vết AC + đủ Positive/Negative/Boundary | Đạt |
