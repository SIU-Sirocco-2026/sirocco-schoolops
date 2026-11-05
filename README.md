# Sirocco SchoolOps

Ứng dụng vận hành trường học gồm ba gói nghiệp vụ, sử dụng dịch vụ của [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core). Dự án của đội SIU Sirocco, Olympic Phần mềm nguồn mở 2026.

## Tải đúng bản để thử

Nhánh local `work/university-workflows` đang nâng cấp nghiệp vụ từ ứng viên SchoolOps `0.2.0-rc.1`. Core SDK hiện dùng `0.1.0-rc.4`; artifact ứng viên được bàn giao local, chưa có release online cho cặp này. Core chạy độc lập và cung cấp Identity, workflow, kho đối tượng, scanner cùng API nền tảng. SchoolOps giữ giao diện, luật nghiệp vụ và database hồ sơ. Đọc [kiến trúc](docs/ARCHITECTURE.md) và [ranh giới ba gói](docs/BUSINESS-MODULES.md).

Đây là nhánh ứng viên, chưa phải release dự thi. Lấy đúng SHA khi được giao review và kiểm tra CI của chính commit đó. `main`, `develop` và tag `v0.1.0-rc.2` có thể còn dùng cách dựng tích hợp trước khi tách repo. Review độc lập và nghiệm thu người dùng thật còn chờ.

```powershell
# Mở thư mục source SchoolOps được bàn giao cùng manifest
cd sirocco-schoolops
node scripts/prepare-core-dependency.mjs --assets-dir "/path/to/core-artifacts"
```

Cần Git, Node 22.16.0, pnpm 11.25.0, Docker Compose và bộ artifact Core được bàn giao. Thay `/path/to/core-artifacts` bằng thư mục chứa bundle và SDK. Lệnh trên kiểm checksum, lấy đúng source Core vào `.local/core-checkout` và tarball build vào `vendor/` trước khi cài dependency SchoolOps. Làm tiếp theo [hướng dẫn cài đặt](docs/INSTALL.md) và [quy trình khởi động hai repo](docs/CONNECTED-CORE.md). Ví dụ dùng Core cổng 18095, Identity 18185 và SchoolOps 18096.

Muốn chỉ thử Core, dùng README của repo Core. [Hướng dẫn Core-only cũ](docs/CORE-ONLY.md) giữ lại để truy vết chế độ dựng cùng source trước đây.

Để dựng SchoolOps với Workflow, object storage, scanner và Identity từ Core đã chạy, xem [cách kết nối hai project](docs/CONNECTED-CORE.md).

Ghi lại `git rev-parse HEAD` trước khi thử. Nếu reviewer được giao một SHA cụ thể, dùng `git fetch origin SHA` rồi `git switch --detach SHA` với giá trị thật trong lời mời; không tự `git pull` giữa lượt thử. Nếu đã có stack trên máy, đặt tên Compose và cặp cổng riêng theo [hướng dẫn cách ly](docs/INSTALL.md#hai-bản-clone-trên-cùng-máy) trước init/startup; đổi riêng thư mục không tách database.

Đăng nhập thử bằng `reporter`, `coordinator`, `technician`, `approver` theo [hướng dẫn vai trò](docs/USER-GUIDE.md). Mỗi bản cài riêng có database riêng; để cùng bàn giao một hồ sơ giữa các thành viên, dùng [một môi trường chung](docs/SHARED-EVALUATION.md).

[Bản thử v0.1.0-rc.2](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.1.0-rc.2) được giữ nguyên để tái lập lịch sử. Ứng viên mới dùng SchoolOps `0.2.0-rc.2` và thư viện Core `0.1.0-rc.4`; hai phía có phiên bản/source riêng. Đối chiếu `sourceRevision` cùng manifest. [Quy trình đóng gói hai repo](docs/RELEASE-PAIR.md) tạo source, SBOM/notices và kiểm cài từ archive trước bàn giao.

Các thao tác mới và cách tạo dữ liệu giả lập nằm trong [hướng dẫn nghiệp vụ đại học](docs/UNIVERSITY-WORKFLOWS.md).

## Bài toán và người sử dụng

SchoolOps hướng tới việc phối hợp giữa người báo, người điều phối, người xử lý và người nghiệm thu trong một trường. Tình huống mẫu là máy chiếu A101 hỏng: cần biết ai đang giữ việc, hạn nào phải xong, bằng chứng nào đã được quét sạch và ai đã nghiệm thu. Hiện chưa có trường triển khai thử hoặc số liệu khảo sát đủ để khẳng định hiệu quả hay quy mô phục vụ thực tế.

G01 xử lý sự cố cơ sở vật chất; G02 chuyển đợt cảnh báo PM2.5 replay thành công việc có nguồn gốc số đo; G03 giới hạn người đọc từng hồ sơ và tệp. Ba gói dùng chung nền tảng hồ sơ, task và bằng chứng. Đội đóng góp lớp tích hợp, gói nghiệp vụ, API/UI và cơ chế đối soát; Keycloak, Flowable, APISIX, PostgreSQL, SeaweedFS và ClamAV giữ vai trò của các thành phần nguồn mở được tích hợp.

Xem [giới thiệu và đối chiếu giải pháp](docs/PROJECT-OVERVIEW.md), [kiến trúc](docs/ARCHITECTURE.md), [ảnh và kịch bản demo](docs/DEMO-MEDIA.md). Để thử việc bàn giao cùng hồ sơ giữa nhiều người, dùng [một môi trường chung](docs/SHARED-EVALUATION.md); không chia mỗi bước của một hồ sơ sang các bản cài có database riêng.

## Trạng thái

Ứng viên có các luồng G01/G02/G03, gói phiên bản, bằng chứng gắn task, đối soát, archive dữ liệu thô G02 và backup/restore cả hai repo. [CI liên repo](.github/workflows/connected.yml) cài từ source Core đã pin, chạy kiểm kết nối, dữ liệu lịch sử, đổi phiên bản gói, browser, bật/tắt nghiệp vụ và diễn tập phục hồi. Kết quả phải đọc theo đúng SHA của từng lượt chạy. Phản hồi người dùng thật theo vai trò còn chờ; xem [ma trận giai đoạn 7](docs/verification/phase-7-acceptance.md).

Bắt đầu: [cài từ source](docs/INSTALL.md), [người dùng](docs/USER-GUIDE.md), [demo xuyên suốt](docs/DEMO-SCRIPT.md), [backup/restore](docs/BACKUP-RESTORE.md), [giới hạn/bảo mật](SECURITY.md). Kỹ thuật: [giai đoạn 7](docs/PHASE-7.md), [gói v1/v2 và cách tạo gói](docs/PHASE-4.md), [G02](docs/PHASE-5.md), [G03](docs/PHASE-6.md), [bằng chứng/worker](docs/PHASE-3.md), [G01](docs/PHASE-2.md), [nền tảng](docs/PHASE-1.md), [OpenAPI](docs/openapi.yaml).

Kiểm chứng và đóng gói từ Git checkout trên demo kỹ thuật riêng (có các bước chủ động gây lỗi/dừng dịch vụ):

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm demo:verify:connection
pnpm demo:verify:g02-history --isolated-demo
pnpm demo:verify:phase4
pnpm exec playwright install chromium
pnpm test:e2e
pnpm demo:verify:modules --isolated-demo
pnpm demo:verify:recovery --with-g02-history
pnpm source:verify
pnpm security:audit
pnpm legal:audit
```

## Mục tiêu

- **Sirocco Core:** tích hợp danh tính/SSO, API gateway, dữ liệu, tệp và workflow qua API.
- **G01 — Cơ sở vật chất:** báo sự cố → xác minh → giao việc → xử lý → nghiệm thu → đóng hồ sơ.
- **G02 — Môi trường:** phát lại dữ liệu PM2.5 có nhãn, kiểm tra chất lượng, cảnh báo và truy nguồn hồ sơ xử lý.
- **G03 — An toàn:** một tình huống giả lập với quyền truy cập hạn chế ở hồ sơ và tệp.
- **Gói nghiệp vụ:** kiểm tra cấu hình trước kích hoạt và giữ tham chiếu phiên bản cho từng hồ sơ.

G01 là luồng triển khai đầu tiên. G02 và G03 dùng lại API hồ sơ/nhiệm vụ/bằng chứng và giao diện chung với quyền, gói và adapter riêng. Tình huống xuyên suốt: giáo viên báo máy chiếu phòng A101 không hoạt động; điều phối xác minh/giao việc; kỹ thuật viên xử lý; người nghiệm thu phê duyệt và đóng hồ sơ.

Các lệnh trên yêu cầu hai deployment đã khởi động và biến kết nối theo [CONNECTED-CORE](docs/CONNECTED-CORE.md). Các bộ phase3/phase7 và `release:prepare` cũ kiểm chế độ tích hợp; không dùng riêng kết quả đó để kết luận bản hai repo đã đạt. Bản phát hành hai repo cần source và bằng chứng của cả hai phía.

## Cấu trúc

```text
apps/
  web/       Giao diện SchoolOps
  api/       API hồ sơ, nhiệm vụ, bằng chứng và quyền
  # Worker giai đoạn 3 hiện dùng apps/api/src/worker.ts và cùng Docker image API
infra/       Cấu hình hạ tầng và môi trường chạy
packs/       Gói nghiệp vụ G01/G02/G03
vendor/      Tarball Core đã kiểm hash, không commit
  # Source Core được chuẩn bị ở .local/core-checkout, không nằm trong source SchoolOps
docs/        Kiến trúc, API và hướng dẫn
```

`demo:verify:phase3` chủ động dừng/khởi động engine/scanner/worker để thử lỗi: chỉ chạy trên stack demo kỹ thuật riêng, tuần tự với các phép kiểm tra khác. Không chạy bài gây lỗi hoặc restore trên môi trường chung khi người khác đang thử. Xem [cài đặt](docs/INSTALL.md) cho lưu ý Windows MSIX.

## Lộ trình

| Mốc                    | Đầu ra                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Ứng viên hai repo      | Core độc lập, SchoolOps kết nối, G01/G02/G03, v1/v2, archive G02 và backup/restore cặp deployment |
| Chờ người thực hiện    | Review mã độc lập, thử trong đội trên một môi trường chung, phản hồi người dùng mục tiêu          |
| Đề xuất tiếp theo      | Image dựng sẵn, macOS/arm64, a11y, tải/hiệu năng và đánh giá bảo mật có phạm vi riêng             |
| Mục tiêu trước hạn nộp | Đối chiếu thể lệ hiện hành, khép lỗi chặn luồng, chốt bằng chứng và bản phát hành dự thi          |

Ngày trong kế hoạch ban đầu không phải ngày xác nhận hoàn thành. Xem [phạm vi bằng chứng](docs/verification/EVIDENCE.md) và [kế hoạch thử người dùng](docs/verification/USER-STUDY.md) để biết phần đã đo và phần chưa có dữ liệu.

## Cộng tác

Quy trình thống nhất ở [CONTRIBUTING.md](CONTRIBUTING.md): Issue → nhánh chức năng → commit tiếng Việt nêu rõ thay đổi → PR → CI/review → merge giữ các commit có ý nghĩa. Xem [bảng đối chiếu lịch sử đã tách](docs/LICH-SU-TACH-COMMIT.md) cho các thay đổi nền tảng và G01.

Tham gia theo [quy tắc ứng xử](CODE_OF_CONDUCT.md); báo lỗ hổng theo [SECURITY](SECURITY.md). Bản RC chưa có xác nhận review mã độc lập; người trong đội cần đọc diff, ghi nhận xét và thử lại trước khi merge chuỗi PR.

Theo dõi công việc và báo lỗi bằng GitHub Issues. Mỗi việc cần có đầu ra kiểm chứng được, người phụ trách và người review. Phân công cụ thể được đội xác nhận khi khởi động.

Mỗi pull request cần nêu thay đổi, cách kiểm tra và giới hạn còn lại. Tài liệu, kiểm thử và lịch sử thay đổi được cập nhật cùng mã nguồn.

## Nguồn gốc và giấy phép

Mã và tài liệu mới dùng [Apache-2.0](LICENSE). Xem [NOTICE](NOTICE), [thành phần bên ngoài](THIRD_PARTY_NOTICES.md) và [rà soát nguồn gốc](docs/PROVENANCE.md). Phụ thuộc giữ giấy phép riêng; source archive không phân phối image hoặc binary bên thứ ba.

Lịch sử source hiện tại không nhập cây mã ứng dụng Eco-Track. Nếu dùng mã ngoài về sau, ghi nguồn/version/phạm vi sửa và giữ giấy phép tương ứng trước khi merge. Release candidate ghi source SHA, version, image digest và bằng chứng tự động; không thay nghiệm thu/review của người thật.

## Dữ liệu demo

Dùng dữ liệu giả lập có nhãn. Không đưa mật khẩu, token, khóa bí mật hoặc dữ liệu cá nhân thật vào kho mã nguồn.
