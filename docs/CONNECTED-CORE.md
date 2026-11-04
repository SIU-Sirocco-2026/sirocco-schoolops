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
| API Foundation | `packages/core/src/app.ts`, `foundation-files.ts`; định danh, tác vụ mẫu và tệp theo quyền tác vụ |
| API connector Core | `packages/core/src/core-connector.ts`; nhóm thao tác Workflow, object storage và scanner cho server được cấp credential |
| Client dịch vụ SchoolOps | `remote-core.ts`; các adapter HTTP giữ interface Workflow, EvidenceStore và VirusScanner |
| Nghiệp vụ SchoolOps | `schoolops.ts`, `schoolops-db.ts`; đăng ký router, nạp gói, danh mục và migration nghiệp vụ |
| G01/G02/G03 | Các gói trong `packs/`, adapter riêng, dùng chung cơ chế hồ sơ, quyền, bằng chứng và outbox |

Image Core biên dịch `@sirocco/core` từ `packages/core` và dùng entrypoint API/worker riêng. Dockerfile kiểm rằng mã `apps/` vắng mặt trong image. SchoolOps build cùng package Core ở phiên bản khóa trong workspace và kết nối các dịch vụ qua HTTP. Compose kết nối chỉ khởi động năm dịch vụ SchoolOps. Gateway Core và Identity có alias trên network kết nối riêng. Hai database và hai worker có vòng đời riêng.

API connector trong [OpenAPI](openapi.yaml) được bảo vệ bằng secret server, so sánh bằng thời gian hằng. Access token người dùng không mở được endpoint connector. Quyền hồ sơ vẫn được kiểm ở SchoolOps theo JWT và membership hiện tại trước khi gọi connector. Giao thức connector hỗ trợ một server ứng dụng tin cậy trong môi trường thử; credential đó có quyền điều phối toàn bộ workflow cho server được kết nối.

Tệp của connector có prefix `connector/schoolops/`. Core chỉ đưa nội dung sang bucket clean sau khi byte khớp quarantine và ClamAV xác nhận sạch. Worker SchoolOps ghi kết quả quét vào hồ sơ, kiểm chính sách bằng chứng theo task và vòng xử lý. Lệnh sửa tác vụ bị gián đoạn được giữ trong outbox SchoolOps và được đối soát khi dịch vụ trở lại.

## Đọc bằng chứng

`demo:verify:connection` ghi `test-results/core-connection-integration.json`. Nó kiểm container SchoolOps, sự vắng mặt credential Flowable/S3, Identity Core, token người dùng bị chặn ở connector và một G01 mới đi hết đến đóng hồ sơ. Byte bằng chứng được tải lại, đối chiếu checksum và process hoàn tất được đọc qua Core. ID container và image Core được so trước và sau thao tác.

Bộ E2E chạy trên gateway ứng dụng kiểm thêm hai nhánh trả lại G01, dữ liệu PM2.5, truy nguồn, ACL G03, thông báo và tệp. Giữ commit, trạng thái source, report và runtime cùng phiên bản khi đóng gói bản dự thi.

## Backup và phục hồi cặp

`backup:create` của bản standalone từ chối SchoolOps đang kết nối Core. Dùng snapshot cặp để giữ database nghiệp vụ, Identity, workflow và byte bằng chứng nhất quán. Công cụ hiện hỗ trợ hai project local dựng từ cùng checkout/cấu hình sinh ban đầu, cùng commit sạch; Core kết nối một SchoolOps tin cậy.

```powershell
$env:SIROCCO_BACKUP_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Mật khẩu backup ít nhất 16 ký tự' -AsSecureString)).Password
pnpm backup:pair:create --core-project sirocco-core-demo --app-project schoolops-connected-demo --output .local/backups/demo-pair.sirocco
```

Giữ mật khẩu ở nơi khác với archive. Snapshot mã hóa AES-256-GCM, chứa sáu database dump của hai project, volume object storage, cấu hình/credential và Git bundle của source. Các database không dùng trong project ứng dụng vẫn được sao lưu để không bỏ sót dữ liệu của bản cài. Công cụ tạm dừng writer SchoolOps rồi Core, lấy fingerprint và dump, sau đó khởi động lại Core trước SchoolOps. Có downtime trong lúc snapshot; không dùng lệnh này trên Core đang phục vụ thêm ứng dụng ngoài cặp được hỗ trợ.

Phục hồi giữ các cổng và issuer Identity cũ. Dừng cặp nguồn để giải phóng cổng trước khi chạy, giữ nguyên volume của nó:

```powershell
docker compose -p schoolops-connected-demo stop
docker compose -p sirocco-core-demo stop
pnpm backup:pair:restore --input .local/backups/demo-pair.sirocco --target D:/SchoolOps-Recovery/demo-pair --core-project sirocco-core-restored --app-project schoolops-restored
```

Thư mục và cả hai project đích phải mới, chưa có container/volume/network. Lệnh phục hồi tự tạo checkout từ Git bundle trong archive, không phụ thuộc object store Git của checkout nguồn. Nó đối chiếu fingerprint của cả hai bộ database và checksum của mọi file trong object volume trước khi mở writer, rồi khởi động hai deployment. Network connector mới được tạo riêng để không trỏ nhầm vào Core nguồn. Source container/volume được giữ nguyên. Không cần chạy `demo:init` hoặc `demo:users` trên dữ liệu vừa phục hồi.

Report nằm trong `.local/pair-restore-report.json` của checkout đích. Báo cáo ready và fingerprint chưa chứng minh mọi luồng đã dùng được; cần kiểm tiếp hồ sơ đang dở, tải tệp và quyền nghiệp vụ.

### Diễn tập tự động trong môi trường thử riêng

```powershell
$env:SIROCCO_CORE_PROJECT = 'sirocco-core-demo'
$env:SIROCCO_CORE_ORIGIN = 'http://localhost:18089'
$env:COMPOSE_PROJECT_NAME = 'schoolops-connected-demo'
$env:SIROCCO_WEB_PORT = '18090'
$env:SIROCCO_AUTH_PORT = '18181'
pnpm demo:verify:recovery
```

Diễn tập dừng engine Core để kiểm outbox/idempotency, chuẩn bị G01 có tệp sạch và G03 hạn chế, backup cặp rồi dừng cặp nguồn. Bản phục hồi dùng hai project/volume mới; kiểm lại token Identity, ID task/process/phiên bản, byte/checksum tệp, quyền G03 và hoàn tất G01 đang dở. Cuối cùng dừng bản phục hồi và mở lại cặp nguồn, kiểm hồ sơ nguồn vẫn ở bước ban đầu. Bộ kiểm ghi `test-results/pair-recovery-integration.json` và `pair-restore-report.json`. Snapshot, mật khẩu ngẫu nhiên, checkout và volume phục hồi được giữ private/local để chẩn đoán; không thêm chúng vào bản phát hành.
