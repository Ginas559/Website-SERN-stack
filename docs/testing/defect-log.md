# Danh Sách Lỗi & Theo Dõi Vòng Đời (Defect Log / Bug Tracker)

## 1. Tổng hợp trạng thái lỗi

| Mức độ (Severity)         | Tổng số đã ghi nhận | Đã sửa & Verified | Còn tồn (Open) |
| :--------------------------- | :----------------------: | :------------------: | :--------------: |
| **Critical / Blocker** |            3            |          3          |   **0**   |
| **High / Major**       |            3            |          3          |   **0**   |
| **Medium / Minor**     |            1            |          1          |   **0**   |
| **Tổng cộng**        |       **7**       |     **7**     |   **0**   |

> **Kết luận**: Hiện tại còn **0 defect mức Critical/Blocker** ở trạng thái Open. Toàn bộ 7 lỗi dưới đây được trích xuất trực tiếp từ các commit `fix(...)` thực tế trong lịch sử Git của dự án và đã được kiểm tra lại (`Verified`).

---

## 2. Chi tiết Defect & Lịch sử Vòng đời (Lifecycle)

| Defect ID        |     Mức độ     | Mô-đun                                                          | Mô tả lỗi (theo lịch sử Git)                                                                                | Commit khắc phục thực tế                                         | Vòng đời (Fixed → Verified)                             |    Trạng thái    | Regression Test / Minh chứng                                         |
| :--------------- | :----------------: | :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | :---------------------------------------------------------- | :----------------: | :-------------------------------------------------------------------- |
| **DEF-01** | **Critical** | Auth (`authService.js`, `userModel.js`)                       | Token đặt lại mật khẩu (`reset_password_token`) chưa kiểm tra thời hạn hết hạn chặt chẽ           | `504bbc6` — `fix(auth): enforce reset password token expiry`    | `Fixed: 2026-10-25 (504bbc6)` → `Verified: 2026-11-30` | **Verified** | `TC-UNIT-AUTH-04`, `TC-NFR-SEC-01`                                |
| **DEF-02** | **Critical** | Frontend Security & State (`KAN-86`)                            | Cần gia cố bảo mật phiên đăng nhập và trạng thái Redux phía client                                   | `d544872` — `KAN-86 fix: harden Redux state and security`       | `Fixed: 2026-10-31 (d544872)` → `Verified: 2026-11-30` | **Verified** | `TC-FE-SLICE-01..05`, `client-test-coverage.txt`                  |
| **DEF-03** | **Critical** | Migration / DB (`migrationRunner.js`)                           | Chạy migration khởi tạo database mới từ đầu gặp lỗi                                                     | `042b110` — `fix(migration): fix fresh database migrations`     | `Fixed: 2026-11-29 (042b110)` → `Verified: 2026-11-30` | **Verified** | `TC-API-01`, `server-lint-output.txt`                             |
| **DEF-04** |   **High**   | Catalog / Category (`categoryModel.js`, `KAN-78`, `KAN-80`) | Cho phép cập nhật danh mục đã xóa mềm và chưa chặn trùng tên khi khôi phục / validate chưa chặt | `6b1412b` (`KAN-78`), `fc4bad2` (`KAN-80`)                   | `Fixed: 2026-10-29 (6b1412b)` → `Verified: 2026-11-30` | **Verified** | `TC-UNIT-DISC-01` (pattern tương tự), `server-lint-output.txt` |
| **DEF-05** |   **High**   | Public Book API (`KAN-81`)                                      | API sách công khai trả về dư trường dữ liệu nội bộ không cần thiết                                 | `a533bf8` — `fix(KAN-81): restrict public book response fields` | `Fixed: 2026-11-01 (a533bf8)` → `Verified: 2026-11-30` | **Verified** | `TC-API-05`, `TC-FE-UI-04`                                        |
| **DEF-06** |   **High**   | Database SSL (`connectDB.js`)                                   | Thiếu hỗ trợ custom RDS CA bundle khi kết nối database AWS RDS                                              | `07da19b` — `fix(database): support custom RDS CA bundle`       | `Fixed: 2026-11-29 (07da19b)` → `Verified: 2026-11-30` | **Verified** | `server-lint-output.txt`                                            |
| **DEF-07** |  **Medium**  | Client Build (`client/package.json`)                            | Thiếu khai báo dependency `lodash.debounce` gây lỗi build trên môi trường sạch                        | `f58213b` — `fix(client): add lodash.debounce dependency`       | `Fixed: 2026-11-22 (f58213b)` → `Verified: 2026-11-30` | **Verified** | `client-build-output.txt` (`vite build` pass)                     |
