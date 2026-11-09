# Kiến trúc Core và SchoolOps

Ứng viên tách thành hai repo. [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core) sở hữu dịch vụ nền tảng và chạy độc lập. SchoolOps sở hữu nghiệp vụ trường học, giao diện, dữ liệu hồ sơ và worker. Hai deployment liên kết bằng Identity và HTTP connector, theo [hướng dẫn cài đặt](CONNECTED-CORE.md).

## Ranh giới triển khai

![Hai deployment Core và SchoolOps, kết nối qua Identity và HTTP connector](media/connected-architecture.svg)

SchoolOps gateway phục vụ web/API. Trình duyệt đăng nhập tại Identity Core; API kiểm token và quyền nghiệp vụ ở mỗi request. API/worker SchoolOps gọi Core connector cho workflow, tệp và scanner, dùng credential giữa server. Core gateway chuyển connector tới Foundation API qua alias riêng. Database nghiệp vụ ở SchoolOps, database nền tảng/Identity/engine cùng kho tệp ở Core. Sơ đồ mô tả môi trường Compose local, chưa phải HA hoặc production.

Mã sơ đồ được giữ trong [connected-architecture.mmd](media/connected-architecture.mmd). SVG xuất bằng Mermaid CLI 12.0.0 với [cấu hình renderer](media/mermaid-config.json), dành cho trình xem không hỗ trợ Mermaid; các mối liên hệ cũng được mô tả bằng văn bản phía trên.

| Trách nhiệm | Core | SchoolOps |
| --- | --- | --- |
| Danh tính | Keycloak, issuer/JWKS, tài khoản demo | Xác thực token, membership và quyền nghiệp vụ |
| API | Gateway/API Foundation, connector | Gateway ứng dụng, API G01/G03 và quản trị gói |
| Workflow | Flowable và adapter có giới hạn | Luật/gói/BPMN được hỗ trợ, command/outbox, đối soát |
| Tệp | SeaweedFS/S3, quét ClamAV, namespace connector | Gắn hồ sơ/task, kiểm quyền, checksum và trạng thái nghiệp vụ |
| Database | Dữ liệu Foundation, Identity, engine | Case, task mirror, gói/revision, audit và ACL |
| Phát hành | Source/lockfile và tarball thư viện Core | Source/lockfile, manifest cặp phiên bản và UI |

## Phụ thuộc lúc build và lúc chạy

SchoolOps dùng `@sirocco/core` đã khóa bằng tarball/integrity để chia sẻ thư viện API, kiểu dữ liệu và adapter. Source Core không nằm trong cây source SchoolOps. `infra/core-dependency.json` pin commit và hash asset; bước chuẩn bị tạo checkout Core riêng trong `.local/`. Build dùng thư viện đã pin, runtime gọi dịch vụ Core qua HTTP. Xem [dependency và giới hạn](CONNECTED-CORE.md#dependency-và-giới-hạn).

API SchoolOps còn lắp các route Foundation từ thư viện Core để phục vụ không gian kiểm nền tảng trong UI; phần dữ liệu probe ở database SchoolOps. Deployment Core có Foundation API/database độc lập và client kiểm riêng. Vì vậy không diễn giải không gian Foundation trong UI SchoolOps là giao diện quản trị toàn bộ Core.

SchoolOps kết nối không khởi động Identity, workflow, kho tệp hoặc scanner riêng và không nhận credential quản trị trực tiếp Flowable/S3 Core. Connector là bên tin cậy giữa server; SchoolOps chịu trách nhiệm kiểm quyền người dùng trước khi gọi. Workflow/BPMN hỗ trợ bị giới hạn, chưa có cam kết plugin tùy ý.

## Gói và dữ liệu nghiệp vụ

G01/G03 dùng chung `cases` API và `CaseWorkspace`, cùng luật xử lý riêng và ACL G03. [Cấu hình nghiệp vụ](BUSINESS-MODULES.md) mô tả bật/tắt theo deployment. Tắt gói chặn API/UI của gói, giữ dữ liệu/process và để worker xử lý command đã nhận; bật lại cần khởi động lại API. Các gói chưa phải các dịch vụ có vòng đời phát hành độc lập.

Mỗi case giữ revision gói/định nghĩa workflow đã dùng. V2 áp dụng cho case mới; case cũ tiếp tục revision đã pin. Command được lưu trước để worker đối soát khi engine tạm ngừng. Tệp chỉ dùng khi sạch, đúng quyền và đúng task; bằng chứng vòng trước không tự thỏa mãn task vòng mới.

G02 đã gỡ khỏi chức năng vận hành. Tombstone HTTP 410 và migration lịch sử hỗ trợ nâng cấp an toàn; worker không chạy ingestion/routing/archive quan trắc. Snapshot mã hóa và archive đọc độc lập bảo toàn dữ liệu cũ theo [runbook retirement](G02-RETIREMENT.md). EcoTrack OLP 2025 được để sau, không nhập luồng quan trắc vào SchoolOps.

G03 kiểm quyền từng hồ sơ/tệp; role quản trị gói không tự có quyền đọc nội dung. Xem [gói phiên bản](PHASE-4.md), [bằng chứng](PHASE-3.md), [G03](PHASE-6.md) và [OpenAPI](openapi.yaml).

## Chứng minh và giới hạn

Bộ gate cặp deployment yêu cầu Core độc lập, kết nối, retirement cài mới/nâng cấp, phiên bản gói, browser, bật/tắt và phục hồi. Kết quả chỉ có giá trị trên đúng cặp source đã chạy; cấu hình [CI connected](../.github/workflows/connected.yml) còn phải được đối chiếu khi khóa bản. Snapshot chứa hai source commit/cấu hình/database/kho tệp; kiểm phục hồi phải tiếp tục được hồ sơ và đọc đúng bằng chứng. Xem [các bộ kiểm](CONNECTED-CORE.md#kiểm-chứng-cặp-deployment).

Core có client HTTP độc lập để kiểm hợp đồng ngoài UI/node_modules. [Client mẫu trong SchoolOps](../examples/headless-client/README.md) còn phục vụ Foundation adapter của ứng dụng; không dùng riêng kết quả đó để chứng minh đã tách deployment. Các report cần đọc theo đúng source/cấu hình. Review mã độc lập, nghiệm thu người dùng thật, HA, tải production và triển khai ngoài môi trường đã kiểm vẫn cần bằng chứng riêng.

`compose.yaml` giữ chế độ tích hợp để tái lập/bảo trì; `compose.connected.yaml` chọn dịch vụ và adapter cho cặp hai repo. [Sơ đồ tích hợp cũ](media/architecture.svg) cùng [Core-only cũ](CORE-ONLY.md) được giữ để truy vết, không đại diện kiến trúc đích.
