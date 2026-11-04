# Kết nối hai checkout Core và SchoolOps

Ứng viên này dùng repo Core local ở commit `1361d28a0ec16f4faf9eaac2374860fd935960b4`. Core sở hữu Identity, gateway nền tảng, workflow, object storage và scanner. SchoolOps sở hữu nghiệp vụ, giao diện và database hồ sơ. Hai deployment giao tiếp qua HTTP.

Cài Node theo `.nvmrc`, pnpm 11.25.0 và Docker Compose 2.24.4 trở lên. Ví dụ dùng hai checkout kề nhau tên `sirocco-core-repo` và `schoolops-app-repo`.

Trong checkout Core:

```powershell
$env:SIROCCO_WEB_PORT = '18095'
$env:SIROCCO_AUTH_PORT = '18185'
$env:SIROCCO_APP_WEB_PORT = '18096'
$env:COMPOSE_PROJECT_NAME = 'sirocco-core-demo'
pnpm install --frozen-lockfile
pnpm build
New-Item -ItemType Directory -Path ../schoolops-app-repo/vendor -Force
pnpm pack --pack-destination ../schoolops-app-repo/vendor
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

Gói build `@sirocco/core@0.1.0-rc.2` cung cấp thư viện dùng lúc build SchoolOps. `pnpm-lock.yaml` giữ integrity của tarball. Source Core nằm ở checkout riêng. Tarball được tạo từ source Core đúng phiên bản và đặt vào `vendor/` khi build. Git loại trừ thư mục này và các tệp cấu hình local.

`demo:verify:connection` kiểm runtime SchoolOps, danh tính Core, quyền connector và một G01 đi đến đóng hồ sơ. Bộ kiểm đọc lại byte bằng chứng và lịch sử workflow từ Core. Snapshot cặp đã được kiểm trên bố trí hai deployment từ cùng checkout. Phục hồi từ hai checkout có commit riêng cần mở rộng snapshot để ghi cả hai nguồn và tarball đã khóa.
