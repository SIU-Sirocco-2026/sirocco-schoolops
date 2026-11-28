# Kết nối Core và SchoolOps

Core và SchoolOps có source, lockfile, database và deployment riêng. SchoolOps dùng HTTP connector Core cho workflow, object storage và scanner; trình duyệt đăng nhập qua Identity Core. Gateway Core dùng alias `sirocco-foundation-api` để tránh trùng tên API trên mạng kết nối.

SchoolOps dùng nguồn và SDK đã ghim trong `infra/core-dependency.json`. Tải cả hai từ release Core rồi chọn thư mục tải bằng `--assets-dir`. Script kiểm SHA-256 trước khi giải nén. Có thể bỏ tùy chọn này khi dùng GitHub CLI có quyền đọc release.

## Khởi động từ checkout SchoolOps mới

Cài công cụ theo [INSTALL](INSTALL.md). Docker Linux engine phải sẵn sàng, cổng 18095/18185/18096 còn trống. Ví dụ PowerShell chạy cùng terminal, bắt đầu ở checkout SchoolOps mới.

Chuẩn bị dependency một lần. Nếu đã làm trong INSTALL, bỏ lệnh script đầu tiên:

```powershell
node scripts/prepare-core-dependency.mjs --assets-dir C:/path/to/core-assets
pnpm install --frozen-lockfile
$schoolopsDirectory = (Get-Location).Path
$coreDirectory = Join-Path $schoolopsDirectory '.local/core-checkout'
```

Khởi động Core trước:

```powershell
Set-Location $coreDirectory
$env:COMPOSE_PROJECT_NAME = 'sirocco-core-demo'
$env:SIROCCO_WEB_PORT = '18095'
$env:SIROCCO_AUTH_PORT = '18185'
$env:SIROCCO_APP_WEB_PORT = '18096'
pnpm --ignore-workspace install --frozen-lockfile
pnpm demo:init
pnpm demo:core:link:init
pnpm demo:up
pnpm demo:core:link:register
node scripts/configure-identity-admin.mjs
pnpm demo:verify
```

Link init tạo credential, mạng riêng và cấu hình connector v2 cho cặp deployment. Lệnh đăng ký client cấp scope theo cấu hình sau khi Core khởi động, và `configure-identity-admin.mjs` cấp quyền quản trị danh tính (`admin`) cho client của SchoolOps. Khi mở terminal mới trên Core hoặc SchoolOps, nhớ nạp các biến từ tệp `.env` tương ứng vào phiên shell trước khi chạy các lệnh vận hành hoặc kiểm thử tách rời. Khi vận hành lại, dùng các lệnh startup thông thường. Việc cấp lại quyền cho client đã thu hồi là thao tác quản trị riêng. Init Core đăng ký redirect cho cổng SchoolOps và khởi tạo tài khoản demo. Không dùng `demo:users` của SchoolOps để quản trị realm Core.

Trong cùng terminal, kết nối SchoolOps:

```powershell
Set-Location $schoolopsDirectory
$env:COMPOSE_PROJECT_NAME = 'schoolops-connected-demo'
Remove-Item Env:SIROCCO_WEB_PORT, Env:SIROCCO_AUTH_PORT, Env:SIROCCO_APP_WEB_PORT -ErrorAction SilentlyContinue
pnpm demo:connect:init $coreDirectory
pnpm demo:up:connected
pnpm demo:core:approval-schema
Get-Content .env | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object { $k, $v = $_.Split('=', 2); [Environment]::SetEnvironmentVariable($k, $v, 'Process') }
$env:SIROCCO_CORE_DIRECTORY = $coreDirectory
$env:SIROCCO_CORE_PROJECT = 'sirocco-core-demo'
$env:SIROCCO_CORE_ORIGIN = 'http://localhost:18095'
pnpm demo:verify:connection
```

Mở [SchoolOps](http://localhost:18096), đăng nhập qua Identity 18185. Tài khoản theo [hướng dẫn](USER-GUIDE.md), mật khẩu `DEMO_PASSWORD` trong `.env` local. Connect sao chép credential connector/mật khẩu demo và sinh secret database SchoolOps riêng. Lệnh từ chối checkout đã có cấu hình để tránh ghi đè deployment đang dùng.

SchoolOps chỉ chạy gateway/web/API/worker/PostgreSQL của mình. Identity, Flowable, SeaweedFS và ClamAV lấy từ Core. Khi mở lại cặp này, dùng `demo:up` ở Core rồi `demo:up:connected` ở SchoolOps; startup không có `--connected` dùng chế độ tích hợp cũ.

## Dependency và giới hạn

### Lệnh tương đương trên Linux

Trong checkout SchoolOps mới, với công cụ đã cài theo INSTALL, dùng Bash bên dưới. Nếu đã chuẩn bị Core một lần thì bỏ lệnh đầu tiên:

```bash
node scripts/prepare-core-dependency.mjs --assets-dir /path/to/core-assets
pnpm install --frozen-lockfile
schoolops_dir="$PWD"
core_dir="$schoolops_dir/.local/core-checkout"
cd "$core_dir"
export COMPOSE_PROJECT_NAME=sirocco-core-demo
export SIROCCO_WEB_PORT=18095 SIROCCO_AUTH_PORT=18185 SIROCCO_APP_WEB_PORT=18096
pnpm --ignore-workspace install --frozen-lockfile
pnpm demo:init
pnpm demo:core:link:init
pnpm demo:up
pnpm demo:core:link:register
node scripts/configure-identity-admin.mjs
pnpm demo:verify
cd "$schoolops_dir"
export COMPOSE_PROJECT_NAME=schoolops-connected-demo
unset SIROCCO_WEB_PORT SIROCCO_AUTH_PORT SIROCCO_APP_WEB_PORT
pnpm demo:connect:init "$core_dir"
pnpm demo:up:connected
pnpm demo:core:approval-schema
set -a && . ./.env && set +a
export SIROCCO_CORE_DIRECTORY="$core_dir"
export SIROCCO_CORE_PROJECT=sirocco-core-demo
export SIROCCO_CORE_ORIGIN=http://localhost:18095
pnpm demo:verify:connection
```

### Phiên bản và quyền connector

Gói build `@sirocco/core` được ghim bằng phiên bản, SHA-256 trong `infra/core-dependency.json` và integrity trong lockfile. Bundle source và SDK thuộc cùng source Core đã đóng gói. Đọc manifest của bản được bàn giao để lấy đúng cặp. Bản cài từ source archive phải qua kiểm cài sạch và phục hồi trước khi nghiệm thu.

Connector v2 dùng credential giữa server, scope theo ứng dụng, operation có schema và registry quyền sở hữu tài nguyên. Khi nâng một cặp v1 đang có hồ sơ, xuất tham chiếu rồi áp dụng quy trình di trú trong `docs/CONNECTOR-MIGRATION.md` của source Core được bàn giao. SchoolOps kiểm quyền người dùng trước khi gọi; token người dùng không thay credential connector. SchoolOps không nhận credential quản trị trực tiếp Flowable/S3 Core. Đây là kết nối demo local, chưa chứng minh plugin/BPMN tùy ý, HA hoặc production.

Xem [cấu hình gói nghiệp vụ](BUSINESS-MODULES.md) để bật/tắt G01/G03. Dữ liệu G02 cũ được quản lý ngoài ứng dụng theo [runbook retirement](G02-RETIREMENT.md).

## Kiểm chứng cặp deployment

Đặt ba biến Core như startup. Chạy tuần tự trên demo kỹ thuật riêng. Với retirement và recovery, dùng archive đã kiểm cùng hash SHA-256 ghi độc lập theo runbook. Chạy lại retirement với `--legacy` trên deployment nâng cấp riêng.

```powershell
pnpm demo:verify:connection
pnpm demo:verify:retirement --isolated-demo --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
pnpm demo:verify:phase4
pnpm exec playwright install chromium
pnpm test:e2e
pnpm demo:verify:modules --isolated-demo
pnpm demo:verify:recovery --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
```

| Bộ kiểm | Phạm vi |
| --- | --- |
| `connection` | Core độc lập, danh tính/credential, G01 hoàn thành, byte bằng chứng |
| `retirement` | Cài mới và nâng cấp, G02 ngừng phục vụ, restart và xác minh archive |
| `phase4` | Phiên bản gói và hồ sơ giữ revision đã ghim |
| `test:e2e` | Browser, vai trò, quyền, biểu mẫu và responsive |
| `modules` | Bật/tắt G01/G03, Foundation vẫn phục vụ, cấu hình cũ không hồi sinh G02 |
| `recovery` | Engine gián đoạn, chống lặp, phục hồi cặp, ACL G03, tiếp tục G01 và xác minh retirement |

Modules tái cấu hình API/worker. Recovery tạm dừng nguồn. Chạy riêng để tránh gián đoạn người thử. Đọc report trong `test-results/` cùng source SHA và cấu hình tương ứng. Kiểm tĩnh, nguồn và giấy phép theo INSTALL.

## Backup và phục hồi

Snapshot mã hóa chứa hai commit, tarball đã khóa, hai bộ database, kho tệp và cấu hình. Tạo backup tạm dừng writer rồi mở lại deployment. Giữ mật khẩu riêng ngoài archive:

```powershell
$env:SIROCCO_BACKUP_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Mật khẩu backup ít nhất 16 ký tự' -AsSecureString)).Password
pnpm backup:pair:create --core-directory $coreDirectory --core-project sirocco-core-demo --app-project schoolops-connected-demo --output .local/backups/demo-pair.sirocco
```

Dừng SchoolOps rồi Core nguồn để nhường cổng, giữ volume/cấu hình. Đích dưới phải chưa tồn tại. Restore tạo checkout/project/volume mới, giữ issuer cũ, kiểm fingerprint database/checksum tệp trước mở writer:

```powershell
pnpm backup:pair:restore --input .local/backups/demo-pair.sirocco --target D:/SchoolOps-Recovery/demo-pair --core-project sirocco-core-restored --app-project schoolops-restored
```

Khi Docker hết dải cấp tự động, truyền `--network-config FILE` vào lệnh restore hoặc recovery. FILE là JSON với ba khóa `core`, `link`, `app`, mỗi giá trị là một subnet IPv4 /24 còn trống. Đối chiếu với mạng Docker và route của máy trước khi chọn. Dải này áp dụng cho project phục hồi mới.

Muốn mở nguồn, dừng đúng project phục hồi rồi mở Core nguồn trước SchoolOps nguồn. Không xóa volume để nhường cổng. Bộ `demo:verify:recovery` diễn tập và mở lại nguồn trong `finally`, giữ project/volume phục hồi để kiểm tiếp.
