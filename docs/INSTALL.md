# Cài ứng viên Core và SchoolOps

Hướng dẫn này dành cho nhánh kiến trúc hai repo. Core chạy dịch vụ nền tảng; SchoolOps kết nối qua HTTP và có database nghiệp vụ riêng. Tag `v0.1.0-rc.2` và nhánh trước khi tách dùng tài liệu đi kèm chính phiên bản đó.

## Chuẩn bị công cụ

| Công cụ    | Phiên bản dùng kiểm chứng           | Kiểm tra                                |
| ---------- | ----------------------------------- | --------------------------------------- |
| Node.js    | 22.16.0                             | `node --version`                        |
| pnpm       | 11.25.0                             | `pnpm --version`                        |
| Git        | Hỗ trợ bundle                       | `git --version`                         |
| GitHub CLI | Tùy chọn, để tự tải asset của repo private | `gh auth status`                   |
| Docker     | Linux containers; Compose từ 2.24.4 | `docker info`, `docker compose version` |

Nếu PowerShell báo không nhận `pnpm`, kiểm tra Node/npm rồi cài đúng phiên bản theo [cách cài bằng npm](https://pnpm.io/installation#using-npm):

```powershell
node --version
npm --version
npm install --global pnpm@11.25.0
pnpm --version
```

Nếu vừa cài Node mà shell chưa nhận lệnh, mở lại terminal. Nếu execution policy chặn `pnpm.ps1`, dùng `pnpm.cmd` thay `pnpm`; không cần đổi policy toàn máy để thử dự án.

Docker cần RAM cho Java/ClamAV và đĩa cho image, database, tệp, snapshot. Windows/WSL2 và GitHub Actions Ubuntu amd64 có bằng chứng kiểm thử. macOS, arm64 và production chưa được nghiệm thu. Xem [ClamAV](https://docs.clamav.net/manual/Installing/Docker.html) khi đánh giá tài nguyên; yêu cầu riêng của scanner chưa đại diện toàn stack.

## Cài SIU SchoolOps

Chạy các bước trong [README](../README.md#chạy-siu-schoolops) từ một bản clone sạch. Lệnh cài tạo cả hai project Docker, nạp dữ liệu mẫu SIU và mở cổng 3001. Các lệnh trong [CONNECTED-CORE.md](CONNECTED-CORE.md) mô tả cách cấu hình từng thành phần khi cần một cặp cổng hoặc project riêng.

## Cài từng thành phần

Từ đúng tag SchoolOps, tải hai asset khớp tên `bundle.name` và `package.name` trong `infra/core-dependency.json` ở bản phát hành ghi trong trường `release`. Với repo phát hành công khai, có thể dùng trình duyệt chưa đăng nhập để tải hai tệp này. Đặt chúng trong cùng thư mục rồi chạy:

```powershell
cd sirocco-schoolops
node scripts/prepare-core-dependency.mjs --assets-dir C:/path/to/core-assets
pnpm install --frozen-lockfile
```

Script kiểm SHA-256 của cả hai tệp, checkout đúng Core vào `.local/core-checkout` và đặt SDK vào `vendor/`. Lockfile kiểm integrity khi cài. Nếu có GitHub CLI đã đăng nhập và quyền đọc kho private, bỏ `--assets-dir` để dùng đường tải từ release của manifest.

SchoolOps `0.2.0-rc.8` dùng Core SDK `0.1.0-rc.9`. Nếu review theo SHA, hãy checkout đúng SHA trước khi cài. Script chỉ dùng lại checkout Core nếu đúng commit và sạch. `.local/`, `vendor/`, `.env` và cấu hình sinh ra không được commit.

## Khởi động và đăng nhập

Làm tuần tự theo [quy trình kết nối](CONNECTED-CORE.md#khởi-động-từ-checkout-schoolops-mới). Nếu đã chuẩn bị dependency ở trên, bỏ lần chuẩn bị lặp lại. Ví dụ chạy Core 18095, Identity 18185, SchoolOps 18096 với hai tên project riêng.

Mở [SchoolOps](http://localhost:18096). Tài khoản theo [hướng dẫn vai trò](USER-GUIDE.md); mật khẩu là `DEMO_PASSWORD` trong `.env` local. Để bàn giao cùng hồ sơ giữa nhiều người, dùng chung một deployment. Các bản cài có database riêng không tự đồng bộ hồ sơ.

`demo:connect:init` chỉ nhận SchoolOps chưa có cấu hình local. Nó lấy Identity/connector từ đúng Core và sinh secret database SchoolOps riêng. Không chạy `demo:init` ở SchoolOps trước connect. Core chạy migration nền tảng; SchoolOps chạy migration thư viện cùng migration nghiệp vụ khi API khởi động. Startup không xóa dữ liệu hay ghi đè active revision gói.

## Hai bản clone trên cùng máy

Tên project Compose quyết định container, network và volume. Hai thư mục có cùng tên project vẫn dùng chung tài nguyên Docker. Mỗi cặp thử mới cần hai tên project chưa dùng và ba cổng trống. Trước init lần đầu, đổi các giá trị trong ví dụ kết nối:

| Phía      | Biến                   | Ví dụ cặp thứ hai     |
| --------- | ---------------------- | --------------------- |
| Core      | `COMPOSE_PROJECT_NAME` | `sirocco-core-trial2` |
| Core      | `SIROCCO_WEB_PORT`     | `18295`               |
| Core      | `SIROCCO_AUTH_PORT`    | `18385`               |
| Core      | `SIROCCO_APP_WEB_PORT` | `18296`               |
| SchoolOps | `COMPOSE_PROJECT_NAME` | `schoolops-trial2`    |

SchoolOps lấy cổng đã đăng ký từ Core khi connect. Ba biến `SIROCCO_CORE_DIRECTORY`, `SIROCCO_CORE_PROJECT`, `SIROCCO_CORE_ORIGIN` của bộ kiểm cũng phải trỏ đúng Core đó. Không trộn secret mới với volume cũ. Ví dụ cài mới không phải công cụ đổi issuer/cổng hoặc di chuyển dữ liệu của bản đã có.

Dừng tạm bằng `docker compose stop` ở SchoolOps rồi Core. Giữ volume/cấu hình. Khi mở lại, chạy `pnpm demo:up` ở Core trước, rồi `pnpm demo:up:connected` ở SchoolOps. Không dùng `down -v` với dữ liệu cần giữ.

## Kiểm tra và phục hồi

Trong SchoolOps đã cài dependency:

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm source:verify
pnpm security:audit
pnpm legal:audit
```

Các bộ kiểm liên repo/browser/phục hồi ở [CONNECTED-CORE](CONNECTED-CORE.md#kiểm-chứng-cặp-deployment). Chạy tuần tự trên demo riêng; bộ modules đổi cấu hình API và bộ recovery tạm dừng nguồn. Không chạy cùng người đang tự test. [CI connected](../.github/workflows/connected.yml) dựng hai phía từ checkout mới theo manifest.

Workflow Foundation và `release:prepare` cũ kiểm chế độ tích hợp. Bản phát hành hai repo phải có source, manifest, giấy phép và bằng chứng cả hai phía. Backup một stack cũ chưa đủ thay [backup cặp deployment](CONNECTED-CORE.md#backup-và-phục-hồi).

Gói hai source archive có `SOURCE-REVISION`, tarball Core và hướng dẫn `START-HERE.md`. Kiểm checksum và làm đúng hướng dẫn trong bộ phát hành. Core/SchoolOps startup đọc metadata này khi không có `.git`; các bộ provenance và backup vẫn cần Git checkout đúng SHA. [Bộ kiểm phát hành](RELEASE-PAIR.md) cài hai archive vào workspace mới và hoàn thành G01 với bằng chứng trước khi đánh dấu bản cài đạt.

## Xử lý lỗi khi tự test

Kiểm `docker compose ps`, `pnpm demo:logs`, `GET /api/health/ready` và report trong `test-results/`. Ở Core dùng đúng checkout/project của Core. Không gửi `docker compose config`, `.env`, token hoặc snapshot lên Issue vì có thể chứa secret.

Nếu mất cấu hình, giữ container/volume và khôi phục cấu hình gốc đúng deployment. Init giữ secret đã có và dừng khi phát hiện cấu hình hiện hữu thiếu secret. Nó không xoay mật khẩu database/Identity hay khôi phục secret đã mất.

`429` yêu cầu chờ quota rồi thử lại. **Chờ đối soát** nghĩa là command đã được giữ để worker xác nhận với engine. Kiểm hồ sơ trước khi gửi lại thao tác bị mất phản hồi; UI không tự gửi lại POST.

Nếu thấy **Đã nhận tệp** nhưng danh sách lỗi, dùng **Làm mới bằng chứng** khi mạng phục hồi. Bằng chứng phải sạch, đúng quyền và đúng task. Client tự viết gửi `X-Task-Id`; replay giữ key/task/tên/nội dung. Task cũ hoặc đổi task trên cùng key bị từ chối; tệp vòng trước vẫn ở lịch sử.

Biểu mẫu chưa gửi ở trong bộ nhớ; bản nháp G03 không lưu browser storage. Khi có revision mới, chủ động làm mới và xác nhận bỏ nội dung trước khi nạp. Reload/rời trang có thể mất phần chưa gửi tùy cảnh báo trình duyệt. Quyền/task ở server quyết định thao tác được chấp nhận.

`PACK_DISABLED` nghĩa là gói đã tắt ở deployment; xem [cấu hình nghiệp vụ](BUSINESS-MODULES.md). Membership ứng dụng thu hồi quyền ở request sau; vô hiệu tại Keycloak chưa có back-channel revocation, nên token đã cấp có thể còn hiệu lực tới hạn nếu membership vẫn bật.

## Docker hết dải mạng mặc định

Nếu Compose báo `all predefined address pools have been fully subnetted`, kiểm tra mạng đang dùng bằng `docker network ls` và `docker network inspect`. Chọn ba subnet chưa dùng. Tạo `.local/compose.override.json` trong từng repo với cấu trúc `{"networks":{"core":{"ipam":{"config":[{"subnet":"<subnet>"}]}}}}`. Repo Core cần thêm mục `core-link` với subnet thứ hai. Repo SchoolOps dùng subnet thứ ba cho `core`. Chạy lại `pnpm siu:setup` trong SchoolOps để tiếp tục.
