# Chạy thử Sirocco Core độc lập

Chế độ Core khởi động Keycloak, APISIX, PostgreSQL, SeaweedFS, ClamAV và Flowable. API chỉ nạp luồng Foundation. SchoolOps web, worker nghiệp vụ và G01/G02/G03 được khởi động qua cấu hình SchoolOps thông thường.

## Chuẩn bị môi trường riêng

Từ một checkout riêng, dùng Docker Compose 2.24.4 trở lên và các phiên bản Node/pnpm trong [hướng dẫn cài đặt](INSTALL.md). Đặt các giá trị sau trong `.env` của checkout riêng. Chọn tên project và cặp cổng chưa được dùng.

```dotenv
COMPOSE_PROJECT_NAME=sirocco-core-demo
SIROCCO_WEB_PORT=18089
SIROCCO_AUTH_PORT=18181
```

Chạy ở thư mục gốc:

```sh
pnpm install --frozen-lockfile
pnpm demo:init
pnpm demo:up:core
pnpm demo:verify:core
```

Gateway lắng nghe ở `http://localhost:18089`. Xem trạng thái tại `/api/health/ready` và thông tin phiên bản tại `/api/config`. Cấu hình API trả `runtime: "core"`. Địa chỉ gốc không có giao diện tác nghiệp.

Bộ kiểm thử xác nhận Gateway chỉ định tuyến API lõi và các đường nghiệp vụ SchoolOps không được đăng ký. Sau đó nó chạy một bản sao của [client HTTP](../examples/headless-client/README.md) bên ngoài checkout. Người báo tạo một tác vụ, gửi lại cùng khóa, thử đổi nội dung và thử hoàn tất sai quyền. Kỹ thuật viên được giao hoàn tất trên Flowable. Kết quả được ghi ở `test-results/core-only-integration.json`.

Phạm vi client hiện tại là định danh, dữ liệu tác vụ và workflow. SeaweedFS và ClamAV chạy trong stack. Giao diện kiểm thử ghi/đọc bằng chứng qua Core và việc kết nối SchoolOps với Core cần phép kiểm riêng.

Xem hoặc dừng stack thử qua cùng cấu hình Compose:

```sh
docker compose -f compose.yaml -f compose.core.yaml ps
docker compose -f compose.yaml -f compose.core.yaml stop
```
