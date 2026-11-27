# Sirocco SchoolOps

Ứng dụng vận hành trường học gồm G01 cơ sở vật chất, G03 an toàn hạn chế và danh mục cơ sở/tài sản SIU. Bản SchoolOps 0.2.0-rc.9 dùng [Sirocco Core 0.2.1-rc.2](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.1-rc.2). Dự án của đội SIU Sirocco, Olympic Phần mềm nguồn mở 2026.

Tình huống mẫu là máy chiếu A101 hỏng: cần biết ai đang giữ việc, hạn nào phải xong, bằng chứng nào đã được quét sạch và ai đã nghiệm thu.

![Trang chủ SIU SchoolOps với quy trình báo, giao việc, xử lý và nghiệm thu trên dữ liệu giả lập](docs/media/rc8-demo/01-trang-chu.png)

Ảnh được ghi tự động từ ứng viên `0c3cc55` với dữ liệu tổng hợp. Xem [G01 desktop](docs/media/rc8-demo/02-g01-desktop.png), [G01 mobile](docs/media/rc8-demo/03-g01-mobile.png) và [SHA/checksum của ảnh](docs/media/rc8-demo/provenance.json).

## Chạy SIU SchoolOps

### 1. Cài công cụ

Cần Git, Node.js 22.16.0, pnpm 11.25.0 và Docker Compose chạy Linux containers. Kiểm tra bằng các lệnh sau.

```powershell
node --version
npm install --global pnpm@11.25.0
pnpm --version
git --version
docker compose version
```

Nếu PowerShell chặn `pnpm.ps1`, dùng `pnpm.cmd`. GitHub CLI dùng để tải asset từ kho có quyền truy cập. [Hướng dẫn cài chi tiết](docs/INSTALL.md)

### 2. Cài cặp Core và SchoolOps

Tải gói nguồn SchoolOps, gói nguồn Core và SDK theo [hướng dẫn cài](docs/INSTALL.md). Giải nén gói SchoolOps vào thư mục mới. Đặt hai tệp của Core cạnh nhau. Giữ nguyên gói nguồn Core để setup kiểm mã băm trước khi giải nén.

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

Setup kiểm SHA-256, cài dependency của hai repo, dựng dịch vụ và nạp dữ liệu mẫu SIU. Sau khi cài, dùng `pnpm siu:status` để xem địa chỉ và phiên bản runtime.

Mở [SIU SchoolOps](http://localhost:3001), đăng nhập bằng `reporter` và giá trị `DEMO_PASSWORD` trong `.env` SchoolOps. Admin xem **Tổng quan → Phiên bản hệ thống** để đối chiếu SHA Core và SchoolOps. [Tài khoản và vai trò](docs/USER-GUIDE.md)

| Lệnh trong thư mục SchoolOps | Khi dùng |
| --- | --- |
| `pnpm siu:setup` | Cài lần đầu hoặc tiếp tục lần cài bị gián đoạn |
| `pnpm siu:up` | Mở Core rồi SchoolOps với dữ liệu hiện có |
| `pnpm siu:stop` | Dừng SchoolOps rồi Core, giữ dữ liệu Docker |
| `pnpm siu:status` | Xem địa chỉ và phiên bản đang trả lời |

## Core và SchoolOps

SchoolOps giữ quy tắc hồ sơ, quyền người dùng và giao diện G01/G03. Core chạy riêng và cung cấp Identity, workflow, kiểm dịch cùng kho tệp qua HTTP. [Manifest](infra/core-dependency.json) ghim source Core và checksum của SDK.

![Sơ đồ deployment Core và SchoolOps, gồm hai gateway cùng connector HTTP](docs/media/connected-architecture.svg)

Xem [hợp đồng connector Core](https://github.com/SIU-Sirocco-2026/sirocco-core/blob/v0.2.1-rc.2/docs/CONNECTOR-CONTRACT.md), [client độc lập](https://github.com/SIU-Sirocco-2026/sirocco-core/tree/v0.2.1-rc.2/examples/independent-client) và [cách đóng gói hai repo](docs/RELEASE-PAIR.md).

## Làm việc trong VS Code

Sau khi cài, mở [SIU.code-workspace](SIU.code-workspace). Explorer hiển thị hai repo Git cạnh nhau.

Sau khi sửa source, kiểm tra trong thư mục SchoolOps:

```powershell
pnpm typecheck
pnpm test
pnpm build
# Cài trình duyệt một lần trước khi chạy bộ kiểm thử giao diện
pnpm exec playwright install chromium
# Kiểm tra UI admin và trạng thái lỗi bằng fixture, không cần stack Docker
node apps/web/test/admin-workspace.browser.mjs
# Kiểm tra luồng trên cặp Core–SchoolOps đã khởi động
pnpm test:e2e
```

`pnpm dev` mở Vite để phát triển UI; API/Core vẫn cần đang chạy và cấu hình theo [hướng dẫn kết nối](docs/CONNECTED-CORE.md). Khi chạy qua Docker, dùng `pnpm siu:up` để dựng lại image từ source hiện tại. Các bài kiểm thử cần dịch vụ thật phải dùng đúng cặp deployment; các lệnh kiểm thử gây lỗi/phục hồi ở phần dưới chỉ dành cho môi trường riêng.

| Phần cần sửa | Thư mục |
| --- | --- |
| Giao diện và thao tác trên trình duyệt | SchoolOps `apps/web` |
| API và quy tắc hồ sơ | SchoolOps `apps/api` |
| Gói quy trình và dữ liệu mẫu | SchoolOps `packs`, `data` |
| Kết nối và lệnh chạy | SchoolOps `infra`, `scripts` |
| API nền, connector và dịch vụ Core | Core `src`, `infra` |

Xem thêm [kiến trúc](docs/ARCHITECTURE.md), [hướng dẫn cài](docs/INSTALL.md) và [nghiệp vụ](docs/UNIVERSITY-WORKFLOWS.md). Khi bàn giao một hồ sơ qua nhiều vai trò, các thành viên dùng chung một [môi trường thử](docs/SHARED-EVALUATION.md).

## Bài toán và người sử dụng

SchoolOps hướng tới việc phối hợp giữa người báo, người điều phối, người xử lý và người nghiệm thu trong một trường. Hiện chưa có trường triển khai thử hoặc số liệu khảo sát đủ để khẳng định hiệu quả hay quy mô phục vụ thực tế.

G01 xử lý sự cố cơ sở vật chất; G03 giới hạn người đọc từng hồ sơ và tệp. Hai gói dùng chung nền tảng hồ sơ, task và bằng chứng. G02 đã được loại khỏi chức năng vận hành; xem [nâng cấp và bảo toàn dữ liệu cũ](docs/G02-RETIREMENT.md). Tích hợp EcoTrack OLP 2025 nằm ngoài đợt này. Đội đóng góp lớp tích hợp, gói nghiệp vụ, API/UI và cơ chế đối soát; Keycloak, Flowable, APISIX, PostgreSQL, SeaweedFS và ClamAV giữ vai trò của các thành phần nguồn mở được tích hợp.

Xem [giới thiệu và đối chiếu giải pháp](docs/PROJECT-OVERVIEW.md), [kiến trúc](docs/ARCHITECTURE.md), [ảnh và kịch bản demo](docs/DEMO-MEDIA.md). Để thử việc bàn giao cùng hồ sơ giữa nhiều người, dùng [một môi trường chung](docs/SHARED-EVALUATION.md); không chia mỗi bước của một hồ sơ sang các bản cài có database riêng.

## Trạng thái

Sprint A đang bổ sung thông báo giao G01 đến inbox: delivery riêng, lease/retry, ACL khi đọc và redrive có audit. Xem [contract, runbook và phạm vi kiểm chứng](docs/SPRINT-A-NOTIFICATIONS.md); chưa đánh dấu nghiệm thu hoặc triển khai lên SIU.

Danh sách phòng do người dùng cung cấp đã có [CSV/JSON nhập danh mục và hướng dẫn](data/institutions/siu-rooms.README.md). `siu:setup` vẫn là seed demo giả lập; dùng quy trình preview/commit trong hướng dẫn khi nhập danh mục vận hành.

Ứng viên đang hoàn thiện các luồng G01/G03, gói phiên bản, bằng chứng gắn task, đối soát và backup/restore cả hai repo. Gate retirement kiểm cài mới, nâng cấp dữ liệu cũ và phục hồi sau khi gỡ G02. [CI liên repo](.github/workflows/connected.yml) và bộ đóng gói phải được kiểm trên đúng cặp source trước bàn giao. Kết quả phải đọc theo đúng SHA của từng lượt chạy. Phản hồi người dùng thật theo vai trò còn chờ; xem [ma trận giai đoạn 7](docs/verification/phase-7-acceptance.md).

Bắt đầu: [cài từ source](docs/INSTALL.md), [người dùng](docs/USER-GUIDE.md), [demo xuyên suốt](docs/DEMO-SCRIPT.md), [backup/restore](docs/BACKUP-RESTORE.md), [giới hạn/bảo mật](SECURITY.md). Kỹ thuật: [giai đoạn 7](docs/PHASE-7.md), [gói v1/v2 và cách tạo gói](docs/PHASE-4.md), [gỡ G02](docs/G02-RETIREMENT.md), [G03](docs/PHASE-6.md), [bằng chứng/worker](docs/PHASE-3.md), [G01](docs/PHASE-2.md), [nền tảng](docs/PHASE-1.md), [OpenAPI](docs/openapi.yaml).

Kiểm chứng và đóng gói từ Git checkout trên demo kỹ thuật riêng (có các bước chủ động gây lỗi/dừng dịch vụ):

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm demo:verify:connection
pnpm demo:verify:retirement --isolated-demo --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
# Trên deployment nâng cấp riêng: thêm --legacy vào lệnh trên
pnpm demo:verify:phase4
pnpm exec playwright install chromium
pnpm test:e2e
pnpm demo:verify:modules --isolated-demo
pnpm demo:verify:recovery --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
pnpm source:verify
pnpm security:audit
pnpm legal:audit
```

## Mục tiêu

- **Sirocco Core:** tích hợp danh tính/SSO, API gateway, dữ liệu, tệp và workflow qua API.
- **G01 — Cơ sở vật chất:** báo sự cố → xác minh → giao việc → xử lý → nghiệm thu → đóng hồ sơ.
- **G03 — An toàn:** một tình huống giả lập với quyền truy cập hạn chế ở hồ sơ và tệp.
- **Gói nghiệp vụ:** kiểm tra cấu hình trước kích hoạt và giữ tham chiếu phiên bản cho từng hồ sơ.

G01 là luồng triển khai đầu tiên. G03 dùng lại API hồ sơ/nhiệm vụ/bằng chứng và giao diện chung với quyền, gói và adapter riêng. Tình huống xuyên suốt: giáo viên báo máy chiếu phòng A101 không hoạt động; điều phối xác minh/giao việc; kỹ thuật viên xử lý; người nghiệm thu phê duyệt và đóng hồ sơ.

Các lệnh trên yêu cầu hai deployment đã khởi động và biến kết nối theo [CONNECTED-CORE](docs/CONNECTED-CORE.md). Các bộ phase3/phase7 và `release:prepare` cũ kiểm chế độ tích hợp; không dùng riêng kết quả đó để kết luận bản hai repo đã đạt. Bản phát hành hai repo cần source và bằng chứng của cả hai phía.

## Cấu trúc

```text
apps/
  web/       Giao diện SchoolOps
  api/       API hồ sơ, nhiệm vụ, bằng chứng và quyền
  # Worker giai đoạn 3 hiện dùng apps/api/src/worker.ts và cùng Docker image API
infra/       Cấu hình hạ tầng và môi trường chạy
packs/       Gói nghiệp vụ G01/G03
vendor/      Tarball Core đã ghim bằng manifest và integrity
  # Source Core được chuẩn bị ở .local/core-checkout, không nằm trong source SchoolOps
docs/        Kiến trúc, API và hướng dẫn
```

`demo:verify:phase3` chủ động dừng/khởi động engine/scanner/worker để thử lỗi: chỉ chạy trên stack demo kỹ thuật riêng, tuần tự với các phép kiểm tra khác. Không chạy bài gây lỗi hoặc restore trên môi trường chung khi người khác đang thử.

## Lộ trình

| Mốc                    | Đầu ra                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Ứng viên hai repo      | Core độc lập, SchoolOps kết nối, G01/G03, gói phiên bản, retirement G02 và backup/restore cặp deployment |
| Chờ người thực hiện    | Review mã độc lập, thử trong đội trên một môi trường chung, phản hồi người dùng mục tiêu          |
| Đề xuất tiếp theo      | Image dựng sẵn, macOS/arm64, a11y, tải/hiệu năng và đánh giá bảo mật có phạm vi riêng             |
| Mục tiêu trước hạn nộp | Đối chiếu thể lệ hiện hành, khép lỗi chặn luồng, chốt bằng chứng và bản phát hành dự thi          |

Ngày trong kế hoạch ban đầu không phải ngày xác nhận hoàn thành. Xem [phạm vi bằng chứng](docs/verification/EVIDENCE.md) và [kế hoạch thử người dùng](docs/verification/USER-STUDY.md) để biết phần đã đo và phần chưa có dữ liệu.

## Cộng tác

Quy trình thống nhất ở [CONTRIBUTING.md](CONTRIBUTING.md): Issue → nhánh chức năng → commit tiếng Việt nêu rõ thay đổi → PR → CI/review → merge giữ các commit có ý nghĩa. Xem [bảng đối chiếu lịch sử đã tách](docs/LICH-SU-TACH-COMMIT.md) cho các thay đổi nền tảng và G01.

Tham gia theo [quy tắc ứng xử](CODE_OF_CONDUCT.md); báo lỗ hổng theo [SECURITY](SECURITY.md). Bản RC chưa có xác nhận review mã độc lập; người trong đội cần đọc diff, ghi nhận xét và thử lại trước khi merge chuỗi PR.

Theo dõi công việc và [báo lỗi qua GitHub Issues](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/issues). Ghi phiên bản SchoolOps và Core, các bước tái hiện và kết quả mong đợi. Xem [changelog](CHANGELOG.md) để kiểm tra phiên bản đã sửa lỗi.

Mỗi pull request cần nêu thay đổi, cách kiểm tra và giới hạn còn lại. Tài liệu, kiểm thử và lịch sử thay đổi được cập nhật cùng mã nguồn.

## Nguồn gốc và giấy phép

Mã và tài liệu mới dùng [Apache-2.0](LICENSE). Xem [NOTICE](NOTICE), [thành phần bên ngoài](THIRD_PARTY_NOTICES.md) và [rà soát nguồn gốc](docs/PROVENANCE.md). Phụ thuộc giữ giấy phép riêng; source archive không phân phối image hoặc binary bên thứ ba.

Lịch sử source hiện tại không nhập cây mã ứng dụng Eco-Track. Nếu dùng mã ngoài về sau, ghi nguồn/version/phạm vi sửa và giữ giấy phép tương ứng trước khi merge. Release candidate ghi source SHA, version, image digest và bằng chứng tự động; không thay nghiệm thu/review của người thật.

## Dữ liệu demo

Dùng dữ liệu giả lập có nhãn. Không đưa mật khẩu, token, khóa bí mật hoặc dữ liệu cá nhân thật vào kho mã nguồn.
