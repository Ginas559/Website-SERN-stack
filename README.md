# SERN Bookstore

Hệ thống bán sách trực tuyến đa chi nhánh xây dựng trên kiến trúc **SERN** (SQL Server, Express.js, React.js, Node.js), hỗ trợ mua sắm, tính phí giao hàng theo khoảng cách bản đồ, phân công giao hàng nội bộ, chat realtime và quản trị theo phân quyền (**Customer**, **Employee**, **Manager**, **Shipper**, **Admin**).

## Công nghệ chính

- **Backend**: Node.js, Express 5, SQL Server (`mssql`), Socket.IO, JWT, `bcryptjs`, `express-validator`, Cloudinary, Nodemailer.
- **Frontend**: React 19, Vite, Redux Toolkit, Axios, Socket.IO Client, Leaflet (bản đồ ghim tọa độ), `@zxing/browser` (quét mã ISBN).
- **Kiểm thử**: `node --test`, `supertest`, `vitest`, React Testing Library, ESLint.

## Cấu trúc thư mục

```text
├── client/          # Giao diện React + Vite
├── server/          # REST API, Socket.IO, SQL migrations & tests
│   ├── server.js
│   └── src/
│       ├── config/
│       ├── controllers/
│       ├── middleware/
│       ├── migration/
│       ├── models/
│       ├── routes/
│       ├── services/
│       └── utils/
└── docs/            # Tài liệu kiểm thử & báo cáo
```

## Hướng dẫn cài đặt và chạy

### Yêu cầu môi trường

- Node.js (phiên bản tương thích với dự án, khuyến nghị LTS)
- SQL Server (local hoặc AWS RDS)

### 1. Cài đặt dependencies

```bash
cd server
npm install

cd ../client
npm install
```

### 2. Cấu hình biến môi trường

- Sao chép [`server/.env.example`](server/.env.example) thành `server/.env` và điền thông tin kết nối SQL Server, secret JWT (`ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`), cấu hình SMTP (nếu dùng email OTP/quên mật khẩu) và Cloudinary (nếu dùng upload ảnh).
- Sao chép [`client/.env.example`](client/.env.example) thành `client/.env` và điền URL backend nếu khác mặc định.
- Khi kết nối AWS RDS qua TLS: đặt `DB_ENCRYPT=true`, `DB_TRUST_SERVER_CERTIFICATE=false` và `DB_CA_CERT_PATH` trỏ tới file AWS RDS Global CA Bundle. Không bật `DB_TRUST_SERVER_CERTIFICATE` trong môi trường production.

### 3. Khởi tạo database và chạy migration

Tạo database `BookStore` trong SQL Server, sau đó chạy migration bằng runner (không chạy thủ công từng file `.sql`):

```bash
cd server
npm run migration:status
npm run migration:run
```

> Lưu ý: Không chỉnh sửa các file migration đã chạy. Khi cần thay đổi schema, hãy tạo file migration mới theo đúng thứ tự số trong `server/src/migration/`.

Để tạo tài khoản Admin ban đầu (nếu chưa có):

```bash
cd server
npm run admin:bootstrap
```

### 4. Khởi động ứng dụng

Mở 2 terminal:

**Terminal 1 — Backend:**

```bash
cd server
npm start
```

**Terminal 2 — Frontend:**

```bash
cd client
npm run dev
```

- Frontend: `http://localhost:5173/`
- Backend health check: `http://localhost:3000/api/health`

## Hướng dẫn sử dụng

Hệ thống chia giao diện và quyền thao tác theo 5 vai trò:

| Vai trò | Chức năng chính |
| :--- | :--- |
| **Customer** (Khách hàng) | Đăng ký/đăng nhập (xác thực email OTP), duyệt/tìm sách, xem Flash Sale, thêm giỏ hàng & yêu thích, ghim vị trí giao hàng trên bản đồ để tính phí vận chuyển, đặt hàng & thanh toán, theo dõi lịch sử đơn, đánh giá sách, đăng bài cộng đồng và chat với chi nhánh. |
| **Employee** (Nhân viên) | Hỗ trợ xử lý đơn hàng tại chi nhánh, chat tư vấn khách hàng và trao đổi nội bộ với Manager. |
| **Manager** (Quản lý chi nhánh) | Quản lý tồn kho và nhân sự thuộc chi nhánh phụ trách, duyệt/xử lý đơn hàng và phân công giao hàng nội bộ. |
| **Shipper** (Giao hàng) | Xem danh sách đơn được phân công, xem bản đồ điểm giao hàng, cập nhật trạng thái giao và tải ảnh bằng chứng giao hàng (Proof of Delivery). |
| **Admin** (Quản trị viên) | Quản lý sách (hỗ trợ tra cứu/quét ISBN), danh mục, chi nhánh (kèm ghim tọa độ bản đồ), chính sách phí giao hàng theo km, khuyến mãi/Flash Sale, người dùng/nhân sự, đánh giá, Audit Log và dashboard thống kê doanh thu/đơn hàng. |

## Kiểm thử & build

**Backend (`server/`):**

```bash
cd server
npm test
npm run lint
```

**Frontend (`client/`):**

```bash
cd client
npm test
npm run lint
npm run build
```

Tài liệu kiểm thử chi tiết nằm tại [`docs/testing/`](docs/testing/).
