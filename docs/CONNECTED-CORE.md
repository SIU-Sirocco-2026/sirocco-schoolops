# Kết nối Core và SchoolOps

Core và SchoolOps có source, lockfile, database và deployment riêng. SchoolOps dùng HTTP connector Core cho workflow, object storage và scanner; trình duyệt đăng nhập qua Identity Core. Gateway Core dùng alias `sirocco-foundation-api` để tránh trùng tên API trên mạng kết nối.

Ứng viên pin Core `764ab38cb2aa7cbb6329dd306d140da3a587136a`. `infra/core-dependency.json` ghi source, release và hash hai asset. Repo Core là nơi phát triển source. Ứng viên này dùng bộ bundle/tarball local có checksum; thay `/path/to/core-artifacts` bằng đường dẫn được bàn giao. Chưa công bố release phụ thuộc mới.

## Khởi động từ checkout SchoolOps mới

Cài công cụ theo [INSTALL](INSTALL.md). Docker Linux engine phải sẵn sàng, cổng 18095/18185/18096 còn trống. Ví dụ PowerShell chạy cùng terminal, bắt đầu ở checkout SchoolOps mới.

Chuẩn bị dependency một lần. Nếu đã làm trong INSTALL, bỏ lệnh script đầu tiên:

```powershell
node scripts/prepare-core-dependency.mjs --assets-dir "/path/to/core-artifacts"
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
pnpm demo:verify
```

Link init tạo credential connector và mạng riêng cho cặp deployment. Init Core đăng ký redirect cho cổng SchoolOps và khởi tạo tài khoản demo. Không dùng `demo:users` của SchoolOps để quản trị realm Core.

Trong cùng terminal, kết nối SchoolOps:

```powershell
Set-Location $schoolopsDirectory
$env:COMPOSE_PROJECT_NAME = 'schoolops-connected-demo'
Remove-Item Env:SIROCCO_WEB_PORT, Env:SIROCCO_AUTH_PORT, Env:SIROCCO_APP_WEB_PORT -ErrorAction SilentlyContinue
pnpm demo:connect:init $coreDirectory
pnpm demo:up:connected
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
node scripts/prepare-core-dependency.mjs --assets-dir "/path/to/core-artifacts"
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
pnpm demo:verify
cd "$schoolops_dir"
export COMPOSE_PROJECT_NAME=schoolops-connected-demo
unset SIROCCO_WEB_PORT SIROCCO_AUTH_PORT SIROCCO_APP_WEB_PORT
pnpm demo:connect:init "$core_dir"
pnpm demo:up:connected
export SIROCCO_CORE_DIRECTORY="$core_dir"
export SIROCCO_CORE_PROJECT=sirocco-core-demo
export SIROCCO_CORE_ORIGIN=http://localhost:18095
pnpm demo:verify:connection
```

### Phiên bản và quyền connector

Gói build `@sirocco/core@0.1.0-rc.4` cung cấp thư viện cho SchoolOps, khóa bằng integrity trong lockfile. Tarball ứng viên có SHA-256 `1a2230f6c90b35a3e9de3285c216521a6adf3d399fe035d7a186299ce5db89c4`. Artifact local hiện được đóng gói bằng pnpm từ source Core sạch đã build; khả năng cài và dựng độc lập phải qua gate bản ứng viên. Khi đổi Core, phát hành asset/manifest/lock mới và kiểm lại cặp phiên bản; không thay tarball dưới cùng manifest.

Connector dùng credential giữa server, giới hạn workflow hỗ trợ và namespace tệp SchoolOps. SchoolOps kiểm quyền người dùng trước khi gọi; token người dùng không thay credential connector. SchoolOps không nhận credential quản trị trực tiếp Flowable/S3 Core. Đây là kết nối demo local, chưa chứng minh plugin/BPMN tùy ý, HA hoặc production.

Xem [ba gói nghiệp vụ](BUSINESS-MODULES.md) để bật/tắt và nâng phiên bản. Worker G02 archive JSON thô hợp lệ/đến muộn sau 720 giờ từ lúc nhận, cấu hình bằng `SIROCCO_G02_ARCHIVE_AFTER_HOURS`. Bản gốc chỉ rời PostgreSQL sau quét, kiểm hash và đọc lại thành công. ID, dữ liệu chuẩn hóa và truy nguyên vẫn ở database; API kiểm quyền/hash khi đọc archive. Bản tin invalid giữ trong database để chẩn đoán.

## Kiểm chứng cặp deployment

Đặt ba biến Core như startup, chạy tuần tự trong SchoolOps trên demo riêng:

```powershell
pnpm demo:verify:connection
pnpm demo:verify:g02-history --isolated-demo
pnpm demo:verify:phase4
pnpm exec playwright install chromium
pnpm test:e2e
pnpm demo:verify:modules --isolated-demo
pnpm demo:verify:recovery --with-g02-history
```

| Bộ kiểm                       | Phạm vi                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| `connection`                  | Core độc lập, danh tính/credential, G01 hoàn thành, byte bằng chứng                  |
| `g02-history`                 | Chuyển tầng JSON, giữ truy nguyên, replay xung đột                                   |
| `phase4`                      | Gói v1/v2 và case giữ revision đã pin                                                |
| `test:e2e`                    | Browser, vai trò, quyền, biểu mẫu, responsive                                        |
| `modules`                     | Tắt G02 khi G01 hoạt động; tắt cả ba khi Foundation còn phục vụ; bật lại giữ dữ liệu |
| `recovery --with-g02-history` | Engine gián đoạn, chống lặp, restore, G03 ACL, tiếp tục G01, đọc archive G02         |

Modules thay cấu hình API; recovery tạm dừng nguồn. Không chạy cùng người đang tự test. Report trong `test-results/` ghi source/điều kiện; [CI connected](../.github/workflows/connected.yml) chạy trên Linux. Kiểm tĩnh/nguồn/giấy phép theo INSTALL. Các kết quả không thay review độc lập và phản hồi người dùng thật.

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

Muốn mở nguồn, dừng đúng project phục hồi rồi mở Core nguồn trước SchoolOps nguồn. Không xóa volume để nhường cổng. Bộ `demo:verify:recovery` diễn tập và mở lại nguồn trong `finally`, giữ project/volume phục hồi để kiểm tiếp.
