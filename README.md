<!-- SPDX-License-Identifier: Apache-2.0 -->

<div align="center">

<img src="docs/media/sirocco-schoolops-v0.2.1-banner.png" alt="Sirocco SchoolOps v0.2.1 Banner" width="100%" />

<h3>Ứng dụng vận hành sự cố cơ sở vật chất (G01), hồ sơ an toàn hạn chế (G03) và danh mục cơ sở trường học trên nền tảng Sirocco Core.</h3>

<p>
  <strong>Tiếng Việt</strong> · <a href="README.en.md">English</a>
</p>

<p>
  <a href="https://schoolops.salgo.io.vn"><img src="https://img.shields.io/badge/Live_Demo-schoolops.salgo.io.vn-8A1538?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.2"><img src="https://img.shields.io/badge/Release-v0.2.2-6A142D?style=flat-square" alt="Release v0.2.2" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.2"><img src="https://img.shields.io/badge/Sirocco_Core-v0.2.2-0B556B?style=flat-square" alt="Sirocco Core v0.2.2" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-1F6FEB?style=flat-square" alt="Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Playwright_E2E-55%2F55_passed-1F883D?style=flat-square" alt="Playwright E2E 55/55" />
  <img src="https://img.shields.io/badge/Stack-React_19_%2B_Express_%2B_PostgreSQL-334155?style=flat-square" alt="Stack" />
</p>

<p>
  <a href="https://schoolops.salgo.io.vn">Bản thử trực tuyến</a> ·
  <a href="https://ecotrack.salgo.io.vn">Eco-Track cùng Core</a> ·
  <a href="#trình-diễn-sản-phẩm">Trình diễn GIF</a> ·
  <a href="#phân-hệ-nghiệp-vụ">Phân hệ nghiệp vụ</a> ·
  <a href="#luồng-vận-hành-g01-và-cô-lập-acl-g03">Luồng G01 &amp; G03</a> ·
  <a href="#kiến-trúc-hai-repo">Kiến trúc hai repo</a> ·
  <a href="#bảo-đảm-kỹ-thuật-và-kiểm-chứng">Kiểm chứng</a> ·
  <a href="#chạy-siu-schoolops">Cài đặt &amp; Chạy</a> ·
  <a href="#tài-liệu">Tài liệu</a>
</p>

</div>

---

**Sirocco SchoolOps** là ứng dụng mã nguồn mở vận hành cơ sở trường học do đội **SIU Sirocco** phát triển. SchoolOps quản lý toàn bộ giao diện, luật nghiệp vụ và dữ liệu cơ sở trường học, đồng thời tách riêng phần xác thực, thực thi quy trình BPMN và lưu trữ tệp kiểm dịch sang [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core) qua giao thức HTTP.

## Trình diễn sản phẩm

<div align="center">
  <img src="docs/media/schoolops-walkthrough.gif" alt="Walkthrough các phân hệ G01, G03 và Quản trị trên Sirocco SchoolOps" width="96%" />
</div>

<details open>
<summary>Tổng hợp màn hình vận hành thực tế trên Desktop &amp; Mobile (390×844)</summary>

<div align="center">
  <img src="docs/media/sirocco-schoolops-v0.2.1-showcase.png" alt="Giao diện G01, G03, danh mục 67 phòng SIU và Mobile 390x844 của SchoolOps v0.2.1" width="100%" />
</div>

</details>

## Phân hệ nghiệp vụ

| Phân hệ | Mô tả luồng xử lý | Điểm nhấn kỹ thuật |
| --- | --- | --- |
| **G01 · Cơ sở vật chất** | Ghi nhận sự cố từ danh mục hoặc QR phòng học (`/?view=g01&room=<id>`), xác minh/bổ sung, giao kỹ thuật viên, nộp minh chứng và nghiệm thu 6 bước. | Hỗ trợ nhánh trả bổ sung &amp; trả xử lý; bắt buộc tệp qua ClamAV trạng thái `Đã quét sạch` trước nghiệm thu; bảo lưu phiên bản gói quy trình (`G01 v4`) trên hồ sơ cũ. |
| **G03 · An toàn hạn chế** | Tiếp nhận và xử lý tình huống nhạy cảm với quyền truy cập giới hạn theo từng hồ sơ. | Cô lập ACL theo trường hợp cụ thể (tài khoản G01 hoặc `admin` biết mã ID vẫn bị chặn); ghi nhận `access log` mọi lượt xem và tải tệp. |
| **Quản trị &amp; Danh mục SIU** | Theo dõi tổng quan vận hành, quản lý tài khoản/vai trò qua Keycloak, cấu hình SLA/tuyến xử lý và nhập danh mục phòng/thiết bị. | Bộ dữ liệu tham chiếu **1 cụm cơ sở · 5 tòa nhà · 67 phòng SIU đối chiếu (tổng 130 bản ghi phòng gồm lưu trữ/demo) · 536 thiết bị mô phỏng**, hộp thư SMTP local kiểm tra thông báo email và cơ chế gửi lại thư lỗi có kiểm soát. |

Xem chi tiết: [Kiến trúc hệ thống](docs/ARCHITECTURE.md) · [Quy trình G01 v4 &amp; QR/SMTP](docs/G01-V4.md) · [Kịch bản demo](docs/DEMO-SCRIPT.md).

## Luồng vận hành G01 và Cô lập ACL G03

<div align="center">
  <img src="docs/media/schoolops-g01-g03-workflow.svg" alt="Sơ đồ luồng vận hành 6 bước G01 (kèm nhánh trả lại, kiểm dịch ClamAV) và cô lập ACL G03" width="100%" />
</div>

## Kiến trúc hai repo

<div align="center">
  <img src="docs/media/schoolops-architecture.svg" alt="Kiến trúc tách lớp hai kho SchoolOps v0.2.1 và Sirocco Core v0.2.2" width="100%" />
</div>

<details>
<summary>Xem mã nguồn sơ đồ Mermaid (`connected-architecture.mmd`)</summary>

```mermaid
flowchart TB
    accTitle: Core và SchoolOps độc lập
    accDescr: SchoolOps có gateway, web, API, worker và database riêng. Trình duyệt đăng nhập qua Identity Core. SchoolOps gọi connector Core cho workflow, tệp và scanner.
    browser["Trình duyệt theo vai trò"]
    subgraph schoolops ["Repo và deployment SchoolOps"]
        app_gateway["Gateway SchoolOps"]
        web["Web G01 / G03"]
        app_api["API và worker SchoolOps"]
        app_db[("Database nghiệp vụ")]
        app_gateway --> web
        app_gateway --> app_api
        app_api --> app_db
    end
    subgraph core ["Repo và deployment Core"]
        identity["Identity Keycloak"]
        core_gateway["Gateway Core"]
        foundation["Foundation API / connector"]
        services["Flowable / S3 / ClamAV"]
        core_db[("Database Core / Identity / engine")]
        core_gateway --> foundation
        foundation --> services
        foundation --> core_db
        identity --> core_db
        services -->|"Flowable"| core_db
    end
    browser --> app_gateway
    browser -->|"Đăng nhập"| identity
    app_api -->|"Xác thực JWT"| identity
    app_api -->|"HTTP / credential server"| core_gateway
```

</details>

## Bảo đảm kỹ thuật và Kiểm chứng

| Tiêu chí kỹ thuật | Hiện thực trên SchoolOps | Nơi kiểm chứng |
| --- | --- | --- |
| **Tách lớp Core — App** | Giữ UI React 19, Express API và PostgreSQL riêng; ghim Core `v0.2.2` qua checksum trong `infra/core-dependency.json` | [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [`infra/core-dependency.json`](infra/core-dependency.json) |
| **Quy trình & Kiểm dịch** | G01 6 bước (có trả bổ sung / trả xử lý), khóa `X-Task-Id` theo vòng và chặn nghiệm thu khi chưa qua ClamAV | [G01-V4.md](docs/G01-V4.md) · [OPERATIONS-V4-QR-SMTP.md](docs/OPERATIONS-V4-QR-SMTP.md) |
| **An toàn dữ liệu & ACL** | G03 cô lập từng hồ sơ khỏi cả G01 lẫn `admin`, ghi nhật ký truy cập `access log` | [ACCESS-MATRIX.md](docs/verification/ACCESS-MATRIX.md) · [`tests/e2e/safety.spec.ts`](tests/e2e/safety.spec.ts) |
| **Tái lập & Phục hồi** | Kiểm tra `pnpm source:verify` (liên kết, OpenAPI 3.1, SPDX, image digest), Playwright 55/55 và backup cặp mã hóa AES-256-GCM | [EVIDENCE.md](docs/verification/EVIDENCE.md) · [RELEASE-PAIR.md](docs/RELEASE-PAIR.md) |

## Vai trò trong demo

Tất cả tài khoản dưới đây dùng dữ liệu giả lập với mật khẩu `DEMO_PASSWORD` trong tệp `.env` được tạo khi cài đặt ([chi tiết hướng dẫn vai trò](docs/USER-GUIDE.md)):

| Tài khoản | Vai trò | Nhiệm vụ chính | Ranh giới quyền |
| --- | --- | --- | --- |
| `reporter` | Người báo | Tạo G01 theo phòng/QR, bổ sung thông tin, xem kết quả | Không thấy thao tác điều phối hay hồ sơ G03 |
| `coordinator` | Điều phối viên | Tiếp nhận, trả bổ sung, phân công kỹ thuật viên và hạn xử lý | Chỉ giao đúng vai trò xử lý/nghiệm thu |
| `technician` | Kỹ thuật viên | Nhận việc, ghi biện pháp/kết quả, tải minh chứng | Chỉ gửi nghiệm thu khi tệp ở trạng thái `Đã quét sạch` |
| `approver` | Người nghiệm thu | Kiểm tra minh chứng sạch, phê duyệt đóng hoặc trả lại xử lý | Không tự nghiệm thu phần mình đã xử lý |
| `safety_reporter` | Người báo G03 | Gửi phản ánh an toàn hạn chế | Xem hồ sơ thuộc quyền sở hữu của mình |
| `safety` | Cán bộ an toàn | Tiếp nhận, giao/xử lý G03, ghi chú nội bộ, xem `access log` | Chỉ đọc hồ sơ G03 được cấp ACL |
| `safety_reviewer` | Nghiệm thu G03 | Rà soát và đóng hồ sơ an toàn | Bị chặn với các hồ sơ ngoài phạm vi ACL |
| `admin` | Quản trị kỹ thuật | Quản lý tài khoản, vai trò, gói nghiệp vụ, danh mục phòng/thiết bị | Không mặc định đọc nội dung hồ sơ G01/G03 |

## Chạy SIU SchoolOps

**Bản phát hành chính thức** sử dụng cặp [SchoolOps `v0.2.2`](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.2) kết nối với [Sirocco Core `v0.2.2`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.2) theo manifest [`infra/core-dependency.json`](infra/core-dependency.json).

**Yêu cầu môi trường:** `Node.js 22.16.0`, `pnpm 11.25.0`, `Git`, `tar` và `Docker Compose` chạy Linux containers.

1. Tải gói nguồn `sirocco-schoolops-0.2.2-source.tar.gz` từ release SchoolOps cùng 2 tệp của Core (`sirocco-core-0.2.2-source.tar.gz` và `sirocco-core-0.2.2.tgz`), đối chiếu `SHA256SUMS`.
2. Giải nén SchoolOps và đặt 2 tệp Core vào thư mục `/path/to/core-assets`, sau đó chạy từ thư mục SchoolOps:

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

3. Truy cập `http://localhost:3001` và đăng nhập bằng `reporter` với mật khẩu `DEMO_PASSWORD` trong `.env`.

Giao diện quản trị chính thức ở [`/admin.html`](http://localhost:3001/admin.html). Tài khoản có vai trò `admin` đăng nhập từ trang chủ sẽ tự mở **Tổng quan** quản trị. Các liên kết quản trị cũ `?view=operations`, `?view=packs`, `?view=campus` chuyển sang mục tương ứng trong giao diện mới. Tạo tài khoản tại **Tài khoản & phân quyền → Tạo tài khoản**. Người có vai trò tác nghiệp vẫn mở được liên kết hồ sơ trực tiếp; mục **Không gian tác nghiệp** mở công cụ nhiệm vụ nền tảng.

| Lệnh vận hành | Chức năng |
| --- | --- |
| `pnpm siu:status` | Kiểm tra phiên bản đang chạy, `SOURCE-REVISION` và trạng thái container |
| `pnpm siu:up` | Khởi động lại cặp stack SchoolOps + Core đã cài |
| `pnpm siu:stop` | Dừng môi trường demo mà vẫn giữ dữ liệu trong volume |

Xem thêm: [Hướng dẫn cài chi tiết](docs/INSTALL.md) · [Kết nối Core nâng cao](docs/CONNECTED-CORE.md) · [Sao lưu &amp; Phục hồi](docs/BACKUP-RESTORE.md).

## Tài liệu

Tại bản phát hành [v0.2.1](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.1) (CI `SchoolOps checks` run [`46606025193`](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/actions/runs/46606025193)): đạt xanh cả hai job `feature-integration` và `foundation` gồm **55/55 ca Playwright E2E** trên Desktop &amp; Mobile `390×844`, `demo:verify:phase7`, `legal:audit` và `release:prepare`.

| Nhóm | Tài liệu |
| --- | --- |
| **Kiến trúc &amp; Tích hợp** | [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [openapi.yaml](docs/openapi.yaml) · [PHASE-2.md](docs/PHASE-2.md) · [PHASE-3.md](docs/PHASE-3.md) |
| **Vận hành &amp; Quy trình** | [INSTALL.md](docs/INSTALL.md) · [USER-GUIDE.md](docs/USER-GUIDE.md) · [G01-V4.md](docs/G01-V4.md) · [OPERATIONS-V4-QR-SMTP.md](docs/OPERATIONS-V4-QR-SMTP.md) · [BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) |
| **Kiểm thử &amp; Phát hành** | [Bằng chứng kiểm thử](docs/verification/EVIDENCE.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md) · [Các bản phát hành](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases) |
| **Cộng đồng &amp; Giấy phép** | [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) · [Báo lỗi](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/issues) · [LICENSE (Apache-2.0)](LICENSE) · [NOTICE](NOTICE) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [PROVENANCE.md](docs/PROVENANCE.md) · [CITATION.cff](CITATION.cff) |
