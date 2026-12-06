<!-- SPDX-License-Identifier: Apache-2.0 -->

<div align="center">

<img src="docs/media/sirocco-schoolops-v0.2.4-banner.png" alt="Sirocco SchoolOps Banner" width="100%" />

<h3>Ứng dụng nguồn mở vận hành sự cố cơ sở vật chất (G01), hồ sơ an toàn hạn chế (G03) và cổng quản trị danh mục trường học trên nền tảng Sirocco Core.</h3>

<p>
  <strong>Tiếng Việt</strong> · <a href="README.en.md">English</a>
</p>

<p>
  <a href="https://schoolops.salgo.io.vn"><img src="https://img.shields.io/badge/Live_Demo-schoolops.salgo.io.vn-8A1538?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.4"><img src="https://img.shields.io/badge/Release-v0.2.4-6A142D?style=flat-square" alt="Release v0.2.4" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4"><img src="https://img.shields.io/badge/Sirocco_Core-v0.2.4-0B556B?style=flat-square" alt="Sirocco Core v0.2.4" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-1F6FEB?style=flat-square" alt="Apache-2.0" /></a>
  <a href="DATA_LICENSE.md"><img src="https://img.shields.io/badge/Data_License-CC_BY_4.0-0E7490?style=flat-square" alt="Data License CC BY 4.0" /></a>
  <img src="https://img.shields.io/badge/Playwright_E2E-55%2F55_passed-1F883D?style=flat-square" alt="Playwright E2E 55/55" />
  <img src="https://img.shields.io/badge/Stack-React_19_%2B_Express_%2B_PostgreSQL-334155?style=flat-square" alt="Stack" />
</p>

<p>
  <a href="https://schoolops.salgo.io.vn">Bản thử trực tuyến</a> ·
  <a href="https://schoolops.salgo.io.vn/admin.html">Cổng quản trị</a> ·
  <a href="https://core.salgo.io.vn">Giới thiệu Sirocco Core</a> ·
  <a href="https://ecotrack.salgo.io.vn">Eco-Track cùng Core</a> ·
  <a href="#phân-hệ-chính">Phân hệ chính</a> ·
  <a href="#kiến-trúc-hai-kho-mã-nguồn">Kiến trúc</a> ·
  <a href="#cài-đặt-và-chạy-nhanh">Cài đặt &amp; Chạy</a> ·
  <a href="#cấu-trúc-kho-mã-nguồn">Cấu trúc mã nguồn</a> ·
  <a href="#tài-liệu">Tài liệu</a>
</p>

</div>

---

**Sirocco SchoolOps** là ứng dụng vận hành cơ sở trường học do đội **SIU Sirocco** phát triển. SchoolOps sở hữu toàn bộ giao diện React 19, API Express, quy tắc nghiệp vụ và cơ sở dữ liệu PostgreSQL riêng, đồng thời kết nối qua HTTP với [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core) để dùng chung định danh SSO (Keycloak), bộ máy quy trình BPMN (Flowable), bản ghi cấu trúc và kho tệp kiểm dịch (SeaweedFS + ClamAV).

## Trình diễn sản phẩm

<div align="center">
  <img src="docs/media/schoolops-walkthrough.gif" alt="Walkthrough các phân hệ G01, G03 và Quản trị trên Sirocco SchoolOps" width="96%" />
</div>

<details>
<summary>Xem tổng hợp màn hình vận hành trên Desktop &amp; Mobile (390×844)</summary>

<div align="center">
  <img src="docs/media/sirocco-schoolops-v0.2.4-showcase.png" alt="Giao diện G01, G03, danh mục 67 phòng SIU và Mobile 390x844 của SchoolOps" width="100%" />
</div>

</details>

## Phân hệ chính

| Phân hệ | Phạm vi tác nghiệp | Bảo đảm kỹ thuật |
| --- | --- | --- |
| **G01 · Sự cố cơ sở vật chất** | Báo sự cố từ danh mục hoặc QR phòng học (`/?view=g01&room=<id>`), tiếp nhận, trả bổ sung, phân công kỹ thuật viên, nộp minh chứng và nghiệm thu 6 bước. | Hỗ trợ nhánh trả bổ sung và trả xử lý; khóa `X-Task-Id` theo vòng xử lý; chặn nghiệm thu nếu tệp chưa đạt trạng thái `Đã quét sạch` từ ClamAV; giữ nguyên phiên bản gói quy trình (`G01 v4`) trên từng hồ sơ. |
| **G03 · An toàn hạn chế** | Tiếp nhận và xử lý phản ánh nhạy cảm với phạm vi truy cập tách biệt theo từng hồ sơ. | Cô lập ACL theo hồ sơ (người dùng G01 và cả `admin` biết mã ID vẫn bị chặn); ghi `access log` mọi lượt xem và tải tệp mà không lưu nội dung nhạy cảm. |
| **Cổng quản trị (`/admin.html`)** | Theo dõi sức khỏe dịch vụ, hàng đợi quy trình/quét tệp/thông báo, quản lý gói nghiệp vụ, cấu hình SLA/tiếp nhận G01, người nhận email và **Email của tôi**. | Giao diện **kiến trúc góc vuông chuẩn tương phản WCAG AA** thống nhất với không gian tác nghiệp (giữ kính mờ có kiểm soát trên thanh điều hướng `.sidebar` / `.topbar`); quản lý tài khoản hai tầng qua Core ([ACCOUNT-ADMIN.md](docs/ACCOUNT-ADMIN.md)) với đồng bộ hai pha có `requestId` bền vững, phân tách quyền quản trị SchoolOps (`admin`) với quyền quản trị danh tính Core (HTTP `403` cục bộ, không đóng cổng quản trị). |
| **Danh mục cơ sở SIU** | Quản lý cụm cơ sở, tòa nhà, tầng, phòng học, thiết bị và nhập danh mục có bước xem trước kèm nhật ký thay đổi. | Bộ dữ liệu tham chiếu **1 cụm cơ sở · 5 tòa nhà · 67 phòng SIU đối chiếu (130 bản ghi phòng gồm lưu trữ/demo) · 536 thiết bị mô phỏng**, kèm hộp thư SMTP local và cơ chế gửi lại thư lỗi có kiểm soát. |

Xem chi tiết: [Kiến trúc hệ thống](docs/ARCHITECTURE.md) · [Quản lý tài khoản qua Core](docs/ACCOUNT-ADMIN.md) · [Quy trình G01 v4 &amp; QR/SMTP](docs/G01-V4.md) · [Kịch bản demo](docs/DEMO-SCRIPT.md).

## Luồng vận hành G01 và Cô lập ACL G03

<div align="center">
  <img src="docs/media/schoolops-g01-g03-workflow.svg" alt="Sơ đồ luồng vận hành 6 bước G01 (kèm nhánh trả lại, kiểm dịch ClamAV) và cô lập ACL G03" width="100%" />
</div>

## Kiến trúc hai kho mã nguồn

SchoolOps ghim [Sirocco Core `v0.2.4`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4) bằng SHA-256 trong [`infra/core-dependency.json`](infra/core-dependency.json) thay vì gộp mã nguồn Core vào repo ứng dụng. Hai hệ thống chạy trên các container, cơ sở dữ liệu và quy trình nâng cấp độc lập.

<div align="center">
  <img src="docs/media/schoolops-architecture.svg" alt="Kiến trúc tách lớp hai kho SchoolOps và Sirocco Core" width="100%" />
</div>

<details>
<summary>Xem sơ đồ Mermaid (`connected-architecture`)</summary>

```mermaid
flowchart TB
    accTitle: Core và SchoolOps độc lập
    accDescr: SchoolOps có gateway, web, API, worker và database riêng. Trình duyệt đăng nhập qua Identity Core. SchoolOps gọi connector Core cho workflow, tệp và scanner.
    browser["Trình duyệt theo vai trò"]
    subgraph schoolops ["Repo và deployment SchoolOps"]
        app_gateway["Gateway SchoolOps"]
        web["Web tác nghiệp & Cổng quản trị"]
        app_api["API và worker SchoolOps"]
        app_db[("Database nghiệp vụ")]
        app_gateway --> web
        app_gateway --> app_api
        app_api --> app_db
    end
    subgraph core ["Repo và deployment Core"]
        identity["Identity Keycloak"]
        core_gateway["Gateway Core"]
        foundation["Foundation API / Connector v2"]
        services["Flowable / S3 / ClamAV"]
        core_db[("Database Core / Identity / Engine")]
        core_gateway --> foundation
        foundation --> services
        foundation --> core_db
        identity --> core_db
        services -->|"Flowable"| core_db
    end
    browser --> app_gateway
    browser -->|"Đăng nhập OIDC"| identity
    app_api -->|"Xác thực JWT"| identity
    app_api -->|"HTTP / Connector v2"| core_gateway
```

</details>

## Cài đặt và chạy nhanh

**Yêu cầu môi trường:** `Node.js 22.16.0` (ghim tại [`.nvmrc`](.nvmrc)), `pnpm 11.25.0`, `Git`, `tar` và `Docker Compose` chạy Linux containers.

### 1. Chạy từ bản phát hành chính thức (khuyến nghị)

Cặp tương thích hiện hành: [SchoolOps `v0.2.4`](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.4) + [Sirocco Core `v0.2.4`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4).

1. Tải `sirocco-schoolops-0.2.4-source.tar.gz` từ trang phát hành SchoolOps cùng 2 tệp của Core (`sirocco-core-0.2.4-source.tar.gz` và `sirocco-core-0.2.4.tgz`), sau đó kiểm tra `SHA256SUMS`.
2. Giải nén SchoolOps, đặt 2 tệp Core vào `/path/to/core-assets`, rồi chạy từ thư mục SchoolOps:

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

3. Mở `http://localhost:3001` cho người dùng tác nghiệp hoặc [`http://localhost:3001/admin.html`](http://localhost:3001/admin.html) cho tài khoản quản trị (mật khẩu tài khoản mẫu nằm trong biến `DEMO_PASSWORD` của tệp `.env` sinh cục bộ).

### 2. Dựng và kiểm thử cho lập trình viên (từ Git checkout)

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm source:verify
```

Các lệnh kiểm thử chuyên sâu:

| Lệnh | Phạm vi kiểm tra |
| --- | --- |
| `node scripts/test-accounts.mjs` | Kiểm thử tích hợp phân quyền hai tầng Core/SchoolOps trên PostgreSQL 17 cô lập |
| `node apps/web/test/admin-workspace.browser.mjs` | Kiểm thử Playwright Cổng quản trị trên Desktop (`1440×1050`) và Mobile (`360×800`) |
| `pnpm test:e2e` | Toàn bộ 55 ca Playwright E2E trên môi trường đang chạy |
| `pnpm legal:audit` | Kiểm toán giấy phép, tạo SBOM CycloneDX và `THIRD_PARTY_NOTICES.txt` |
| `pnpm siu:status` / `pnpm siu:up` / `pnpm siu:stop` | Kiểm tra trạng thái, khởi động lại hoặc dừng stack mà vẫn giữ dữ liệu volume |

Xem thêm: [Hướng dẫn cài chi tiết](docs/INSTALL.md) · [Kết nối Core nâng cao](docs/CONNECTED-CORE.md) · [Sao lưu &amp; Phục hồi](docs/BACKUP-RESTORE.md).

## Vai trò trong môi trường thử nghiệm

Tất cả tài khoản mẫu dùng dữ liệu giả lập với mật khẩu `DEMO_PASSWORD` trong `.env` ([chi tiết hướng dẫn vai trò](docs/USER-GUIDE.md)):

| Tài khoản | Vai trò | Nhiệm vụ chính | Ranh giới quyền |
| --- | --- | --- | --- |
| `reporter` | Người báo | Tạo G01 theo phòng/QR, bổ sung thông tin, xem kết quả | Không thấy thao tác điều phối hay hồ sơ G03 |
| `coordinator` | Điều phối viên | Tiếp nhận, trả bổ sung, phân công kỹ thuật viên và hạn xử lý | Chỉ giao đúng vai trò xử lý/nghiệm thu |
| `technician` | Kỹ thuật viên | Nhận việc, ghi biện pháp/kết quả, tải minh chứng | Chỉ gửi nghiệm thu khi tệp ở trạng thái `Đã quét sạch` |
| `approver` | Người nghiệm thu | Kiểm tra minh chứng sạch, phê duyệt đóng hoặc trả lại xử lý | Không tự nghiệm thu phần mình đã xử lý |
| `safety_reporter` | Người báo G03 | Gửi phản ánh an toàn hạn chế | Chỉ xem hồ sơ do mình tạo |
| `safety` | Cán bộ an toàn | Tiếp nhận, xử lý G03, ghi chú nội bộ, xem `access log` | Chỉ đọc hồ sơ G03 được cấp ACL |
| `safety_reviewer` | Nghiệm thu G03 | Rà soát và đóng hồ sơ an toàn | Bị chặn với hồ sơ ngoài phạm vi ACL |
| `admin` | Quản trị kỹ thuật | Quản trị hệ thống, gói nghiệp vụ, danh mục phòng/thiết bị, tài khoản | Không đọc ngầm nội dung hồ sơ G01/G03; quản lý danh tính yêu cầu thêm quyền Core |

## Cấu trúc kho mã nguồn

```text
sirocco-schoolops/
├── apps/
│   ├── api/        # Express API, worker outbox, G01/G03, account-admin và unit/integration tests
│   └── web/        # React 19 + Vite (Không gian tác nghiệp & Cổng quản trị /admin.html)
├── packs/          # Gói quy trình BPMN và lược đồ nghiệp vụ bất biến (g01, g03)
├── data/           # Dữ liệu tham chiếu danh mục 67 phòng SIU (room.txt) và tài sản mẫu
├── infra/          # Cấu hình APISIX, digest image khóa chặt, manifest phụ thuộc Core
├── scripts/        # Công cụ cài đặt, kiểm định nguồn, sao lưu mã hóa cặp và kiểm thử tích hợp
├── tests/e2e/      # Bộ kiểm thử Playwright E2E đa vai trò
└── docs/           # Kiến trúc, OpenAPI 3.1, hướng dẫn vận hành và bằng chứng kiểm thử
```

## Bảo đảm kỹ thuật và Kiểm chứng

| Tiêu chí | Hiện thực trên SchoolOps `v0.2.4` | Bằng chứng |
| --- | --- | --- |
| **Tách lớp Core — App** | Giữ UI React 19, Express API và PostgreSQL riêng; ghim Core `v0.2.4` qua SHA-256 trong `infra/core-dependency.json` | [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [`infra/core-dependency.json`](infra/core-dependency.json) |
| **Phân quyền hai tầng** | Tách quyền `admin` SchoolOps khỏi quyền quản trị danh tính Core; chuẩn HTTP `403`/`404`/`503`; hoàn tác khi Core từ chối trước side-effect | [ACCOUNT-ADMIN.md](docs/ACCOUNT-ADMIN.md) · [`scripts/test-accounts.mjs`](scripts/test-accounts.mjs) |
| **Quy trình & Kiểm dịch** | G01 6 bước (có trả bổ sung / trả xử lý), khóa `X-Task-Id` theo vòng và chặn nghiệm thu khi chưa qua ClamAV | [G01-V4.md](docs/G01-V4.md) · [OPERATIONS-V4-QR-SMTP.md](docs/OPERATIONS-V4-QR-SMTP.md) |
| **An toàn dữ liệu & ACL** | G03 cô lập từng hồ sơ khỏi cả G01 lẫn `admin`, ghi nhật ký truy cập `access log` | [ACCESS-MATRIX.md](docs/verification/ACCESS-MATRIX.md) · [`tests/e2e/safety.spec.ts`](tests/e2e/safety.spec.ts) |
| **Tái lập & Phục hồi** | `pnpm source:verify` (liên kết, OpenAPI 3.1, SPDX, image digest), Playwright 55/55, SBOM CycloneDX và backup cặp mã hóa AES-256-GCM | [EVIDENCE.md](docs/verification/EVIDENCE.md) · [RELEASE-PAIR.md](docs/RELEASE-PAIR.md) |

## Tài liệu

| Nhóm | Tài liệu |
| --- | --- |
| **Kiến trúc &amp; Tích hợp** | [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [ACCOUNT-ADMIN.md](docs/ACCOUNT-ADMIN.md) · [openapi.yaml](docs/openapi.yaml) |
| **Vận hành &amp; Quy trình** | [INSTALL.md](docs/INSTALL.md) · [USER-GUIDE.md](docs/USER-GUIDE.md) · [G01-V4.md](docs/G01-V4.md) · [OPERATIONS-V4-QR-SMTP.md](docs/OPERATIONS-V4-QR-SMTP.md) · [BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) |
| **Kiểm thử &amp; Phát hành** | [Bằng chứng kiểm thử](docs/verification/EVIDENCE.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md) · [Các bản phát hành](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases) |
| **Cộng đồng &amp; Giấy phép** | [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) · [Báo lỗi](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/issues) · [LICENSE (Apache-2.0)](LICENSE) · [DATA_LICENSE.md (CC BY 4.0)](DATA_LICENSE.md) · [NOTICE](NOTICE) · [REUSE.toml](REUSE.toml) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [PROVENANCE.md](docs/PROVENANCE.md) · [CITATION.cff](CITATION.cff) |
