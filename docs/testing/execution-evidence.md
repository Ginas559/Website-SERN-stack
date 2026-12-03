# Bằng Chứng Thực Thi Kiểm Thử (Execution Evidence)

## 1. Tổng hợp kết quả chạy thực tế

| Hạng mục | Lệnh thực thi | Kết quả | Độ phủ (Coverage) | Tệp minh chứng (Log) |
| :--- | :--- | :--- | :---: | :--- |
| **Backend Tests + Coverage** | `npm --prefix server run test:coverage` | **47/47 Pass (100%)** | **77.36% Lines / Stmts**, 69.02% Branch, 84.61% Funcs | [server-test-coverage.txt](evidence/server-test-coverage.txt) |
| **Backend NFR Security** | `npm --prefix server run test:nfr` | **5/5 Pass (100%)** | — | [nfr-security-output.txt](evidence/nfr-security-output.txt) |
| **Backend ESLint** | `npm --prefix server run lint` | **0 Errors** | — | [server-lint-output.txt](evidence/server-lint-output.txt) |
| **Frontend Tests + Coverage** | `npm --prefix client run test:coverage` | **12/12 Pass (100%)** | **72.15% Lines**, **71.51% Stmts** | [client-test-coverage.txt](evidence/client-test-coverage.txt) |
| **Frontend ESLint** | `npm --prefix client run lint` | **0 Errors** | — | [client-lint-output.txt](evidence/client-lint-output.txt) |
| **Frontend Production Build** | `npm --prefix client run build` | **Build Success** | — | [client-build-output.txt](evidence/client-build-output.txt) |

---

## 2. Tổng kết các chỉ số chất lượng kiểm thử

| Hạng mục đo lường | Ngưỡng mục tiêu | Kết quả đạt được | Trạng thái |
| :--- | :---: | :--- | :---: |
| Số tầng kiểm thử đã triển khai | ≥ 4 tầng | **5 tầng** (Unit, Integration, API, UI/Component, NFR Security) | Đạt |
| Độ phủ dòng lệnh mô-đun cốt lõi | ≥ 70% | **77.36% (Backend)** & **72.15% (Frontend)** | Đạt |
| Tỉ lệ test case tự động hóa | ≥ 70% | **92.19%** (59/64 test cases) | Đạt |
| Tỉ lệ test pass trên CI | 100% | **100%** (59/59 pass, lint & build xanh) | Đạt |
| Số defect Critical/Blocker còn tồn | 0 | **0** (7/7 defect đã Verified kèm commit & Regression Test) | Đạt |
| Truy vết AC + Ca âm & Ca biên | Đầy đủ | Có ma trận truy vết AC + đủ Positive/Negative/Boundary | Đạt |
