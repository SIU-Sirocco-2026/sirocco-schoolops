# Kết nối hai checkout Core và SchoolOps

Ứng viên này dùng [repo Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core) ở commit `1ad117769defd1e6ad8022fc41483a1fa58588f3`. Core sở hữu Identity, gateway nền tảng, workflow, object storage và scanner. SchoolOps sở hữu nghiệp vụ, giao diện và database hồ sơ. Hai deployment giao tiếp qua HTTP. Gateway Core gọi API nội bộ qua alias riêng `sirocco-foundation-api` để tránh trùng tên dịch vụ giữa các project.

Cài Node theo `.nvmrc`, pnpm 11.25.0 và Docker Compose 2.24.4 trở lên. Ví dụ dùng hai checkout kề nhau tên `sirocco-core-repo` và `schoolops-app-repo`.

Với quyền đọc repo SchoolOps, chạy `pnpm core:prepare` trước khi cài dependency. Lệnh tải source bundle Core và tarball từ release phụ thuộc, kiểm SHA-256 theo `infra/core-dependency.json`, dựng checkout Core tại `.local/core-checkout` và đặt tarball vào `vendor/`. CI dùng cùng lệnh với token đọc của repo SchoolOps. Source gốc vẫn phát triển tại repo Core.

Trong checkout Core:

```powershell
$env:SIROCCO_WEB_PORT = '18095'
$env:SIROCCO_AUTH_PORT = '18185'
$env:SIROCCO_APP_WEB_PORT = '18096'
$env:COMPOSE_PROJECT_NAME = 'sirocco-core-demo'
pnpm install --frozen-lockfile
node scripts/pack-core.mjs ../schoolops-app-repo/vendor
pnpm demo:init
pnpm demo:core:link:init
pnpm demo:up
pnpm demo:verify
```

Trong checkout SchoolOps mới:

```powershell
$env:COMPOSE_PROJECT_NAME = 'schoolops-connected-demo'
Remove-Item Env:SIROCCO_WEB_PORT, Env:SIROCCO_AUTH_PORT
pnpm install --frozen-lockfile
pnpm demo:connect:init ../sirocco-core-repo
pnpm demo:up:connected
$env:SIROCCO_CORE_PROJECT = 'sirocco-core-demo'
$env:SIROCCO_CORE_ORIGIN = 'http://localhost:18095'
pnpm demo:verify:connection
```

Mở `http://localhost:18096` và đăng nhập qua Identity cổng 18185. Core đăng ký redirect khi chạy init lần đầu. Xem [hướng dẫn sử dụng](USER-GUIDE.md) để biết tài khoản demo. Lệnh connect:init sao chép credential connector và mật khẩu tài khoản mẫu, đồng thời sinh cấu hình database SchoolOps riêng.

Gói build `@sirocco/core@0.1.0-rc.2` cung cấp thư viện dùng lúc build SchoolOps. Lệnh đóng gói lấy source sạch và dùng image Linux cố định trên cả Windows và Linux. SHA-256 của ứng viên là `c14cf7ba32e458da7e1f1d3490c5ca02df901476a409d27f1ee00b61ea1fc59f`. `pnpm-lock.yaml` giữ integrity của tarball. Git loại trừ `vendor/` và các tệp cấu hình local.

`demo:verify:connection` kiểm runtime SchoolOps, danh tính Core, quyền connector và một G01 đi đến đóng hồ sơ. Bộ kiểm đọc lại byte bằng chứng và lịch sử workflow từ Core.

## Backup và phục hồi

Xem [cấu trúc và cấu hình gói nghiệp vụ](BUSINESS-MODULES.md) để bật/tắt G01, G02 hoặc G03 và nâng phiên bản.

Worker G02 chuyển JSON thô hợp lệ hoặc đến muộn sang kho đối tượng sau 720 giờ tính từ lúc nhận. Điều chỉnh `SIROCCO_G02_ARCHIVE_AFTER_HOURS` trong `.env` trước khi khởi động. Worker giữ dữ liệu gốc trong PostgreSQL cho đến khi quét và đọc lại bản sao thành công. PostgreSQL giữ ID, hash, dữ liệu chuẩn hóa, liên kết truy nguyên và đường dẫn đối tượng. API đọc lại JSON theo quyền hiện hành và kiểm hash trước khi trả về. Bản tin invalid giữ lại để chẩn đoán. `pnpm demo:verify:g02-history --isolated-demo` kiểm tự động chuyển tầng và đọc truy nguyên bằng bản tin phát lại.

Snapshot mã hóa chứa cả hai commit, tarball Core đã khóa, hai bộ database, kho tệp và cấu hình của hai checkout. Lệnh tạo tạm dừng writer trong lúc chụp dữ liệu rồi mở lại cả hai deployment. Chọn mật khẩu riêng và giữ bên ngoài archive.

```powershell
$env:SIROCCO_BACKUP_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Mật khẩu backup ít nhất 16 ký tự' -AsSecureString)).Password
pnpm backup:pair:create --core-directory ../sirocco-core-repo --core-project sirocco-core-demo --app-project schoolops-connected-demo --output .local/backups/demo-pair.sirocco
```

Để phục hồi, dừng hai project nguồn cho trống cổng, giữ volume của chúng, rồi chạy lệnh bên dưới. Lệnh tạo checkout và project/volume mới, khôi phục issuer cũ, kiểm fingerprint database và checksum tệp trước khi mở lại writer.

```powershell
pnpm backup:pair:restore --input .local/backups/demo-pair.sirocco --target D:/SchoolOps-Recovery/demo-pair --core-project sirocco-core-restored --app-project schoolops-restored
```

Để diễn tập trong môi trường thử riêng, đặt `SIROCCO_CORE_DIRECTORY` tới checkout Core và chạy `pnpm demo:verify:recovery`. Lệnh kiểm thêm khởi tạo workflow sau khi engine ngừng, quyền hồ sơ G03, tải đúng byte tệp, tiếp tục hồ sơ G01 trong bản phục hồi và mở lại cặp nguồn.
