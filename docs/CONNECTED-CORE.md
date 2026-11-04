# Chạy SchoolOps trên Sirocco Core độc lập

Một checkout có thể dựng hai project Docker Compose riêng. Sirocco Core sở hữu Identity, Gateway, Workflow, object storage và scanner. SchoolOps có API, worker, web, gateway tác nghiệp và database hồ sơ riêng. Người dùng đăng nhập qua Identity Core. API và worker SchoolOps sử dụng connector HTTP của Core, thay cho credential quản trị Flowable hoặc S3.

## Chuẩn bị

Dùng Docker Compose 2.24.4 trở lên. Cài Node/pnpm và chạy init theo [INSTALL](INSTALL.md) trong checkout riêng. Chọn tên project, network và các cổng chưa được dùng. Các lệnh dưới đây sử dụng PowerShell:

```powershell
pnpm install --frozen-lockfile
pnpm demo:init
pnpm demo:core:link:init
```

Lệnh cuối sinh credential cho một ứng dụng server trong `.local/core-connector.env`. Chạy lại giữ nguyên credential. Thư mục này chỉ local, có quyền truy cập hạn chế và được Git ignore. Hai lệnh up tự đọc cấu hình đó.

## Khởi động Core

```powershell
$env:COMPOSE_PROJECT_NAME = 'sirocco-core-demo'
$env:SIROCCO_WEB_PORT = '18089'
$env:SIROCCO_AUTH_PORT = '18181'
pnpm demo:up:core
pnpm demo:verify:core
```

Core gateway ở `http://localhost:18089`, Identity ở `http://localhost:18181`. API công bố `runtime: core`; không có route nghiệp vụ SchoolOps. Database Foundation giữ tác vụ và file Foundation. Bảng phòng, thiết bị, hồ sơ SchoolOps và registry gói được tạo tại database của ứng dụng.

## Kết nối SchoolOps

Giữ Core chạy, rồi đổi tên project và cổng web trong cùng PowerShell:

```powershell
$env:COMPOSE_PROJECT_NAME = 'schoolops-connected-demo'
$env:SIROCCO_WEB_PORT = '18090'
$env:SIROCCO_AUTH_PORT = '18181'
pnpm demo:up:connected
pnpm demo:users
$env:SIROCCO_CORE_PROJECT = 'sirocco-core-demo'
$env:SIROCCO_CORE_ORIGIN = 'http://localhost:18089'
pnpm demo:verify:connection
pnpm exec playwright test g01.spec.ts environment.spec.ts safety.spec.ts
```

Mở `http://localhost:18090`. SchoolOps này đăng nhập trên Identity cổng 18181. Các tài khoản demo theo [hướng dẫn sử dụng](USER-GUIDE.md). `demo:users` đồng bộ địa chỉ redirect với ứng dụng kết nối; dùng môi trường demo riêng vì nó cập nhật cấu hình client web trong realm đang chạy.

## Ranh giới trong mã và API

| Phần | Điểm vào và trách nhiệm |
| --- | --- |
| API Foundation | `apps/api/src/app.ts`, `foundation-files.ts`; định danh, tác vụ mẫu và tệp theo quyền tác vụ |
| API connector Core | `core-connector.ts`; nhóm thao tác Workflow, object storage và scanner cho server được cấp credential |
| Client dịch vụ SchoolOps | `remote-core.ts`; các adapter HTTP giữ interface Workflow, EvidenceStore và VirusScanner |
| Nghiệp vụ SchoolOps | `schoolops.ts`, `schoolops-db.ts`; đăng ký router, nạp gói, danh mục và migration nghiệp vụ |
| G01/G02/G03 | Các gói trong `packs/`, adapter riêng, dùng chung cơ chế hồ sơ, quyền, bằng chứng và outbox |

Chế độ Core không nạp module router và migration SchoolOps. Compose kết nối chỉ khởi động năm dịch vụ SchoolOps. Gateway Core và Identity có alias trên network kết nối riêng. Hai database và hai worker có vòng đời riêng.

API connector trong [OpenAPI](openapi.yaml) được bảo vệ bằng secret server, so sánh bằng thời gian hằng. Access token người dùng không mở được endpoint connector. Quyền hồ sơ vẫn được kiểm ở SchoolOps theo JWT và membership hiện tại trước khi gọi connector. Giao thức connector hỗ trợ một server ứng dụng tin cậy trong môi trường thử; credential đó có quyền điều phối toàn bộ workflow cho server được kết nối.

Tệp của connector có prefix `connector/schoolops/`. Core chỉ đưa nội dung sang bucket clean sau khi byte khớp quarantine và ClamAV xác nhận sạch. Worker SchoolOps ghi kết quả quét vào hồ sơ, kiểm chính sách bằng chứng theo task và vòng xử lý. Lệnh sửa tác vụ bị gián đoạn được giữ trong outbox SchoolOps và được đối soát khi dịch vụ trở lại.

## Đọc bằng chứng

`demo:verify:connection` ghi `test-results/core-connection-integration.json`. Nó kiểm container SchoolOps, sự vắng mặt credential Flowable/S3, Identity Core, token người dùng bị chặn ở connector và một G01 mới đi hết đến đóng hồ sơ. Byte bằng chứng được tải lại, đối chiếu checksum và process hoàn tất được đọc qua Core. ID container và image Core được so trước và sau thao tác.

Bộ E2E chạy trên gateway ứng dụng kiểm thêm hai nhánh trả lại G01, dữ liệu PM2.5, truy nguồn, ACL G03, thông báo và tệp. Giữ commit, trạng thái source, report và runtime cùng phiên bản khi đóng gói bản dự thi.

Backup SchoolOps một project chưa chứa database Identity/Workflow và object volume của Core độc lập. Cần bản sao nhất quán của cả hai project và phép thử phục hồi cặp trước khi dùng cách triển khai này làm bản nộp.
