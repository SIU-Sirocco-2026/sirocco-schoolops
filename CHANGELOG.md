# Changelog

## [v0.2.4](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.4) - 2026-12-03

### Fixed

- Khắc phục lỗi chữ đen trên nền đỏ ở tiêu đề khối `.campus-overview` trong mục **Cơ sở & danh mục** (`/admin.html?view=admin-catalog`), đặt chữ trắng `#ffffff` đạt tương phản cao và bổ sung kiểm thử E2E (`tests/e2e/admin-entry.spec.ts`).
- Đặt nền đỏ đậm SIU cho logo chữ vàng tại màn hình đăng nhập quản trị (`.adm-login-logo`), sửa lỗi co hẹp khung tải `.adm-auth-screen > .adm-loading` và nâng độ tương phản chữ phụ (`#66758a` → `#525e70`) theo WCAG AA.

### Changed

- Định hình lại giao diện toàn hệ thống SchoolOps (Cổng quản trị `/admin.html`, không gian tác nghiệp G01/G03, danh mục cơ sở SIU, trang chủ và hộp thoại **Email của tôi**) sang phong cách góc vuông kiểu sổ bộ kỹ thuật: bỏ nền gradient pastel và bo tròn viên thuốc (`14px–30px`), dùng nền phẳng `#f3f5f8`, khung vuông `0px` (nút/ô nhập `2px`), khối `.campus-overview` nền phẳng đỏ đậm SIU `#6a102a` kèm đường kẻ vàng SIU `#d69c3c` trên đỉnh và vạch dọc chia cột số liệu `tabular-nums`.
- Chuyển thanh tab `.campus-tabs` trong panel sang dạng gạch chân phẳng để loại bỏ lồng thẻ, giữ nguyên kính mờ có kiểm soát trên `.sidebar`/`.topbar` và tương thích `prefers-reduced-transparency` / `forced-colors`.
- Ghim [Sirocco Core `v0.2.4`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4) trong `infra/core-dependency.json` và đồng bộ `README.md`, `README.en.md`, `docs/openapi.yaml`.

## [v0.2.3](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.3) - 2026-12-03

### Fixed

- Chuẩn hóa mã HTTP của `/api/admin/accounts`: trả đúng `403` (`IDENTITY_ADMIN_REQUIRED`, `CORE_MEMBERSHIP_REQUIRED`) khi quản trị viên SchoolOps thiếu hoặc bị thu hồi quyền quản trị Core, giữ `404` cho `ACCOUNT_NOT_MANAGED`, và chỉ dùng `503` cho lỗi cấu hình hoặc gián đoạn kết nối giữa hai dịch vụ (`CONNECTOR_SCOPE_DENIED`, `INVALID_CONNECTOR`, `ACCOUNT_CORE_AUTH_MISMATCH`, `ACCOUNT_CORE_UNAVAILABLE`).
- Tách bộ lọc từ chối quyền cổng quản trị (`isAdminPortalAccessDenial`) khỏi `isVerifiedAccessDenial` ở frontend để lỗi thiếu quyền Core chỉ giới hạn trong mục **Tài khoản & phân quyền**, không làm đóng phiên quản trị SchoolOps.
- Hoàn tác ngay trạng thái khóa tạm và bản ghi `account_provisioning` mới tạo nếu Core từ chối trước khi thay đổi danh tính, ngăn việc admin thiếu quyền Core làm khóa oan tài khoản đang hoạt động hoặc để lại bản ghi `pending` treo.
- Sửa lỗi dữ liệu cũ và nút **Tạo tài khoản** còn hiển thị sau khi bị thu hồi quyền Core trong lúc mở biểu mẫu tạo/phân quyền (`AccountAdministration`); không bật nhầm trạng thái chờ đồng bộ khi bị từ chối quyền, đồng thời giữ nguyên chế độ đồng bộ lại khi thực sự mất kết nối mạng.
- Chặn `scripts/backup-pair.mjs` nhận nhầm commit của repo cha SchoolOps khi thư mục Core là bản giải nén gói nguồn không có `.git` độc lập (`resolveCoreCheckout` dùng `GIT_CEILING_DIRECTORIES`, `--show-toplevel` và `--git-common-dir`).

### Changed

- Thiết kế lại Cổng quản trị (`/admin.html`) và hộp thoại **Email của tôi** theo ngôn ngữ **SIU Liquid Glass** thống nhất với không gian tác nghiệp: thanh bên và thanh công cụ kính mờ nổi, giữ logo SIU gốc trong suốt, mục đang chọn dùng chữ đậm màu thương hiệu, bỏ nhãn thừa/thẻ lồng nhau, gộp dải chỉ số vận hành 4 cột liền mạch (`tabular-nums`) và neo chân trang cố định ở đáy.
- Cập nhật `README.md`, `README.en.md` và `docs/ACCOUNT-ADMIN.md` đồng bộ phiên bản `v0.2.3` kết nối Sirocco Core `v0.2.3`.

## [v0.2.2](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.2) - 2026-12-02

- Tài khoản quản trị vào trang **Tổng quan** sau khi đăng nhập. Các liên kết quản trị cũ mở mục tương ứng trong cổng quản trị. Liên kết hồ sơ vẫn mở không gian tác nghiệp.
- Nút **Email của tôi** cho phép người dùng lưu địa chỉ nhận thông báo và bật hoặc tắt lựa chọn nhận thư. Mỗi người chỉ chỉnh được địa chỉ của tài khoản đang đăng nhập.
- Bổ sung hướng dẫn vận hành SMTP và kiểm thử điều hướng, lưu địa chỉ, thu hồi quyền và cập nhật đồng thời.
- Cập nhật `fast-xml-parser` lên `5.12.1` và ghim Sirocco Core `v0.2.3`.

## [v0.2.1](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.1) - 2026-12-01

### Added

- Bổ sung `README.en.md` song ngữ Anh–Việt và gắn liên kết bản chạy thử trực tuyến (`https://schoolops.salgo.io.vn`).
- Kiểm tra sẵn sàng `/api/health/ready` trong `scripts/up.mjs` và tự khởi động lại APISIX (`restart: true`) khi `api` hoặc `web` khởi động lại trong `compose.yaml`.
- Đồng bộ gói phụ thuộc [Sirocco Core v0.2.2](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.2) và gỡ tệp nhị phân `SO GIAO VU 26-27.doc` khỏi kho nguồn (giữ bản thuần văn bản `data/surveys/room.txt`).

### Fixed

- Chặn lỗi `RangeError: Invalid time value` khi trường ngày hạn xử lý hoặc lịch rà soát không hợp lệ trước khi gọi `.toISOString()` trong `CaseWorkspace` và `FacilityActions`.
- Gắn phạm vi thông báo lưu thành công theo đúng mã liên hệ (`receiptId === selected.id`) trong `EmailContacts`, sửa nhãn phụ thanh bên quản trị thành `Cổng quản trị`, tinh chỉnh bộ lọc và lưới 2 cột di động trong `admin.css` và `liquid-campus.css`.
- Loại bỏ thẻ `<h1>` ẩn trùng lặp trên trang chủ khi chưa đăng nhập (`main.tsx`).
- Trong `HallExplorer`, chỉ hiển thị nút lọc tầng khi có ngữ cảnh danh mục phòng, chuẩn hóa nhãn tầng bằng `surveyFloorLabel()` và hiển thị tách bạch số phòng có mã đối chiếu với tổng bản ghi danh mục.
- Đồng bộ số liệu danh mục phòng (`67` phòng đối chiếu, `130` bản ghi phòng gồm lưu trữ/demo, `536` thiết bị mô phỏng) trong `README.md` và `docs/SIU-REFERENCE.md`.

## [v0.2.0](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.0) - 2026-11-28

### Fixed

- Thu gọn bố cục danh sách hồ sơ G01 trên màn hình di động `390x844` để hàng hồ sơ đầu tiên hiển thị ngay trên màn hình đầu (`ERR-06`).
- Xóa thông báo `.adm-success` cũ khi mở hộp thoại tạo hoặc phân quyền tài khoản mới trong `AccountAdministration` (`ERR-10`).
- Hỗ trợ deep link rút gọn `/?view=g01&room=<id>` khi không truyền kèm `&report=new` (`ERR-10`).
- Cập nhật các bộ kiểm thử Playwright E2E khớp với UI và dữ liệu phòng từ `room.txt` (`ERR-07`).

### Changed

- Kết nối [Sirocco Core v0.2.1](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.1) và loại bỏ các tệp bàn giao nội bộ khỏi mã nguồn chính thức.
- Bổ sung bước `configure-identity-admin.mjs`, `pnpm demo:core:approval-schema` và nạp `.env` trong `docs/CONNECTED-CORE.md`.

## 0.2.0-rc.9

- Kết nối Core 0.2.1-rc.2 để quản lý tài khoản và quyền cùng các luồng nghiệp vụ SchoolOps.
- Dùng gói nguồn và SDK từ release Core. Script kiểm SHA-256, phiên bản nguồn và nội dung Core đã giải nén khi cài lại.
- Bổ sung ghi chú giấy phép cho fixture trình duyệt, cập nhật hướng dẫn cài cặp và đường dẫn báo lỗi.

## 0.2.0-rc.8

- Hướng dẫn cài cặp từ đúng tag và gói Core đã tải, có kiểm SHA-256.
- Chạy Connected CI khi cập nhật nhánh nộp `submission/siu`.
- [Ghi chú bản phát hành](docs/releases/0.2.0-rc.8.md)

## Chưa phát hành — hướng dẫn bản thử

- README/INSTALL ghim source đã có CI và browser đạt, nêu riêng giới hạn nghiệm thu, cách đổi SHA và cách tái lập RC2 cũ. Bổ sung hai suite boundaries/headless còn thiếu trong chuỗi lệnh README để gate phát hành có đủ bằng chứng.

## Chưa phát hành — giữ bản nhập khi đọc lỗi

- Lỗi đọc mạng/5xx giữ detail, nội dung Actions và tệp đã chọn; báo đang giữ snapshot cũ, cho tiếp tục soạn và khóa gửi đến khi xác nhận lại trạng thái. Không tự replay mutation.
- HTTP 401/403/404 xóa snapshot case/list/report và vô hiệu hóa phản hồi cũ tới muộn. Lỗi kiểm phiên ở client được phân biệt với phản hồi từ server, tránh coi một lần chưa kiểm được phiên là quyền đã bị từ chối.

## Chưa phát hành — quota bộ kiểm client

- Bộ kiểm client một file đọc readiness/quota và chờ reset khi ngân sách thấp trước khi bắt đầu, tránh chạm giới hạn IP dùng chung với các suite trước. Không tăng quota hoặc thêm retry mutation vào client.
- Khi child client thất bại ngoài dự kiến, báo HTTP/code đã lọc, không in token hoặc nội dung trả về để chẩn đoán lỗi CI.

## Chưa phát hành — bảo vệ secret khi cài lại

- Init mới vẫn sinh secret riêng; khi đã có realm/S3 config, thiếu/rỗng secret hoặc mất `.env` thì dừng trước khi ghi tệp, tránh tự tạo mật khẩu mới không khớp volume cũ.
- Startup kiểm đủ secret/file JSON và đối chiếu credential demo/S3 với config trước Docker/build; báo tên biến hoặc file lỗi, không in giá trị. Không tự xoay mật khẩu database/Identity hoặc xóa dữ liệu.

## Chưa phát hành — phạm vi bộ lọc

- Giải thích thẻ tổng theo quyền truy cập, độc lập với bộ lọc danh sách; hiển thị nhóm/trạng thái/việc của tôi/tìm kiếm đã áp dụng và số hồ sơ/trang tương ứng.
- Thêm Bỏ bộ lọc về tất cả hồ sơ được cấp quyền và trang đầu, giữ nội dung form tạo đang nhập. Giữ nguyên API và kiểm quyền; thẻ tổng tiếp tục chọn nhóm và bỏ các bộ lọc khác.

## Chưa phát hành — nội dung chưa lưu

- Cảnh báo khi form tạo, thao tác case hoặc tệp mới chọn có thể bị bỏ bởi chuyển view/case, Back/Forward trong history app hoặc reload. Từ chối giữ nội dung và focus; form sạch hoặc route không làm mất form không hỏi thừa. Không lưu bản nháp G03 vào browser storage.
- POST tạo/upload được server nhận được đánh dấu sạch đúng thời điểm. Khi đọc thấy revision mới trong lúc còn sửa, giữ nội dung và báo cần chủ động làm mới; không âm thầm ghi đè dữ liệu người khác. Manual refresh hỏi trước khi có thể remount form.
- Trong lúc làm mới hồ sơ hoặc gửi thao tác, tạm khóa các ô thao tác và vùng chọn/tải bằng chứng, tránh nhận nội dung mới ngay trước khi phản hồi cũ thay form. Mở lại sau khi đọc xong; không tự gửi lại yêu cầu.

## Chưa phát hành — client HTTP độc lập

- Thêm ví dụ client Node một file ngoài UI, nhận token qua environment, gọi Identity và foundation qua gateway; không phụ thuộc module ứng dụng, không tự replay POST hoặc chuyển tiếp token qua redirect.
- Thêm bộ kiểm từ bản sao ngoài Git/node_modules: tạo/replay cùng nhiệm vụ, xung đột nội dung, sai vai trò, giới hạn admin và technician hoàn tất workflow thật. Báo cáo dùng cùng source/runtime và tham gia gate phát hành; ghi rõ foundation vẫn là adapter probe của SchoolOps.

## Chưa phát hành — polling đối soát

- Chờ đọc detail/danh sách hoàn tất rồi mới hẹn lượt đối soát tiếp theo, tránh request chồng khi mạng chậm; dừng khi rời hồ sơ, ready hoặc lỗi quyền/phiên, chờ đủ quota khi 429.
- Tạm ngưng polling lúc tab ẩn, tiếp tục khi hiện; callback cũ không đặt lỗi hoặc làm mới danh sách sau khi rời case. Lỗi polling có trạng thái riêng, bỏ khi đọc lại thành công và dùng bộ lọc hiện tại khi cập nhật danh sách.

## Chưa phát hành — upload đúng vòng xử lý

- Upload G01/G02/G03 bắt buộc `X-Task-Id` từ hồ sơ đang thao tác. Server kiểm task dưới khóa hồ sơ trước khi ghi object/file/event; POST tới muộn của vòng cũ nhận 409 thay vì trở thành bằng chứng vòng mới.
- Replay giữ task gốc; cùng key nhưng khai báo task khác bị xung đột, không đổi nhãn bằng chứng. Thiếu task nhận 400. UI, client kiểm thử và OpenAPI được cập nhật cùng hợp đồng; client tự viết cần nâng cấp tương ứng.

## Chưa phát hành — kết quả tải bằng chứng

- Xác nhận riêng khi server đã nhận tệp, sau đó đọc danh sách/quét độc lập; lỗi GET không làm người dùng hiểu rằng cần tải lại tệp vừa nhận. Có nút làm mới bằng chứng, giữ lỗi đọc riêng và không hiển thị trạng thái rỗng khi chưa đọc được dữ liệu.
- Khóa gửi lặp trong lúc upload, giữ tệp/key khi chưa xác nhận kết quả; đổi task tạo lại vùng bằng chứng, bỏ kết quả UI sau khi rời task cũ.
- Phản hồi JSON bị ngắt sau HTTP thành công có hướng dẫn kiểm tra kết quả trước khi gửi lại, giữ status gốc; không tự gửi lại thao tác.

## Chưa phát hành — thao tác đồng thời và membership

- Hồ sơ đã đổi revision trả xung đột và hướng dẫn làm mới trước khi xét action của tab cũ, sau khi đã kiểm quyền đọc; người ngoài quyền vẫn không thấy chi tiết hồ sơ.
- Bổ sung bộ kiểm riêng cho hai tab chuyển bước/lưu kết quả, hai thành viên tổ nhận cùng việc, tắt membership và thu hồi role với token đã cấp; khôi phục fixture và kết thúc hồ sơ giả bằng workflow/bằng chứng thật. Bộ này yêu cầu môi trường thử cách ly.

## Chưa phát hành — kính mờ và bố cục mobile

- Tạo lớp kính mờ nhẹ cho điều hướng/thanh trên và đăng nhập; giữ nền hồ sơ, trường nhập và thông báo đặc, đồng bộ khoảng cách/bo góc và tương phản đường viền điều khiển.
- Thu gọn phần đầu khi mở hồ sơ trên điện thoại, giữ heading ngữ nghĩa, focus và đường quay lại; chuyển đăng xuất lên thanh trên.
- Thêm lựa chọn Giảm hiệu ứng được lưu trên trình duyệt, nền đặc khi không hỗ trợ blur và kiểm forced-colors/reduced-motion. Không thay đổi luật hoặc quyền nghiệp vụ.

## Chưa phát hành — phiên đăng nhập và tải hồ sơ

- Phản hồi truy vấn danh sách cũ không còn tắt trạng thái tải hoặc đưa lỗi vào bộ lọc mới; bỏ kết quả sau khi rời màn hình. Refresh chờ danh sách không được mở lại hồ sơ đã rời.
- Hiển thị hướng dẫn kiểm kết nối/đăng nhập lại khi không làm mới được phiên; không gửi yêu cầu nghiệp vụ nếu thiếu token và không tự gửi lại mutation.
- Bổ sung phép tái hiện browser với lỗi GET đến sai thứ tự và unit tests cho phiên hết hạn/thiếu token, giữ body và idempotency key.

## Chưa phát hành — môi trường thử độc lập

- Cho phép chọn cổng web/Identity local cùng tên Compose riêng để các bản clone không dùng nhầm container và volume của nhau. Giữ cổng mặc định 8088/8180.
- Sinh và đồng bộ redirect đăng nhập theo cổng; các bộ verify, Playwright, Vite và CLI gói dùng cùng cấu hình local. Readiness nội bộ không phụ thuộc cổng host của Identity.
- Restore kiểm tra gateway tại cổng của bản phục hồi, giữ phạm vi project và dữ liệu nguồn; bổ sung kiểm thử cấu hình và hướng dẫn cài hai bản trên cùng máy.

## Chưa phát hành — giao diện làm việc

- Sắp xếp không gian theo vai trò; chuyển nhiệm vụ nền tảng vào công cụ kiểm tra, giữ phần việc đang chờ và hướng dẫn bước tiếp theo trong hồ sơ.
- Dùng liên kết có mã hồ sơ, hỗ trợ tải lại và lịch sử trình duyệt; trên màn hình nhỏ tách danh sách với chi tiết, trả focus khi quay lại.
- Chỉnh bố cục, tương phản, kích thước thao tác và chọn tệp; kiểm tra định dạng/kích thước theo chính sách của từng phiên bản gói trước khi tải.
- Việt hóa đăng nhập bằng theme kế thừa của Keycloak, đồng bộ cấu hình trình bày mà không tạo lại realm hoặc dữ liệu.
- Thêm kiểm thử điều hướng, chính sách tệp, đăng nhập tiếng Việt và bố cục mobile. Bản này cần phản hồi người dùng thật; các tag RC đã phát hành giữ nguyên.

## 0.1.0-rc.2 — 2026-10-25

- Dependency audit được lưu trong bằng chứng release và ràng buộc source sạch/lockfile; release notes được chọn theo phiên bản thay vì cố định RC1.
- Ghi SPDX Apache-2.0 và tham chiếu LICENSE/NOTICE trong từng tệp mã/công cụ do đội viết; giữ riêng giấy phép thành phần bên ngoài và không đổi bundle đã pin.
- Xử lý phản biện tài liệu: hướng dẫn lấy đúng source, mô tả bài toán/đóng góp, sơ đồ kiến trúc, ảnh và video G01 có revision/checksum.
- Bổ sung thử nhiều vai trò trên một stack, kế hoạch người dùng mục tiêu, điều kiện đạt/rớt, ma trận quyền, mẫu lỗi và CODE_OF_CONDUCT; giữ trạng thái chờ người thử và review mã.
- Nâng Ajv lên 8.18.0 và fast-xml-parser lên 5.7.0 sau audit production; thêm cổng CI và lưu notice MIT của entities từ commit upstream đã pin.
- Bỏ đường dẫn profile cá nhân trong source mới, giữ helper Docker Windows theo cấu hình local; kiểm tra đường dẫn công khai và phiên bản Node.

## 0.1.0-rc.1 — 2026-10-25

- Thêm cold backup mã hóa và restore vào project mới; kiểm chứng ba database, checksum kho tệp, đăng nhập/workflow/idempotency/ACL/lineage và đối soát báo cáo sau khôi phục.
- Thông báo lỗi gateway/quota có bước tiếp theo, giữ biểu mẫu, điều tiết polling; kiểm thử mobile cho các vai trò xử lý và từ chối browser flaky khi đóng gói.
- Khóa digest image, gắn source/version vào runtime/report, kiểm tra OpenAPI/link/nguồn riêng tư, tạo archive tái tạo được cùng manifest/checksum/notes/bằng chứng.
- Chốt Apache-2.0 cho mã mới, nguồn gốc/notice, inventory/SBOM, hướng dẫn cài/người dùng/vận hành/demo/bảo mật. Phản hồi người dùng thật và review chuỗi PR còn chờ.

## Nội dung tích hợp từ các giai đoạn trước

- Thêm G02 PM2.5 replay có expected results, quality/raw/normalized, rule/episode/lineage và cán bộ đóng có lý do qua Case/Task/Evidence dùng chung.
- Thêm G03 tình huống an toàn giả lập, ACL theo case/current role, kiểm tra mọi đường list/search/report/notification/file, nhật ký truy cập không ghi nội dung; admin không có quyền đọc ngầm.
- Bổ sung tài khoản demo theo subject/issuer, bộ nghiệm thu 4–6, kiểm thử browser mobile và tài liệu/OpenAPI/CI.

- Thêm registry gói bất biến, validator schema/seed/role/action/BPMN trong tập hỗ trợ, CLI validate/install/activate và UI trạng thái/lỗi; case pin revision, v1 giữ chính sách cũ còn v2 yêu cầu ảnh sạch.

- Thêm upload/cách ly bằng chứng vào SeaweedFS, kiểm tra định dạng/kích thước/checksum, quét ClamAV thật và tải tệp theo quyền; nghiệm thu yêu cầu bằng chứng sạch gắn với lần xử lý hiện tại.
- Thêm outbox/worker/retry/đối soát theo business key và task history; guard duy nhất tại engine chặn trùng workflow sau mất phản hồi; audit ghi policy/phiên bản/bằng chứng và phân biệt hệ thống quét với người tải.
- Thêm báo cáo đang mở/quá hạn/hoàn thành và danh sách nguồn dùng cùng quyền; kiểm chứng thu hồi membership/role/tổ bằng token còn hạn.
- Bổ sung kiểm thử lỗi engine/worker/scanner/storage và crash sau engine mutation, kiểm thử web upload/download và hai vòng trả lại; cập nhật Compose, OpenAPI, CI và hướng dẫn giai đoạn 3.

- Tách lại lịch sử nền tảng/G01 thành các commit tiếng Việt theo chức năng trên nhánh mới; giữ nhánh cũ, ghi đối chiếu snapshot và kết quả kiểm tra, bổ sung hướng dẫn đóng góp và mẫu Issue/PR.

- Add full phase 2 G01 business flow: incident catalog/report/case code, verification and supplementation, individual/team assignment with deadline, receipt, work notes, acceptance/rework and approval/closure.
- Add case-scoped role/assignee/step checks, revision checks, pinned package/schema snapshot/workflow definition and chronological actor/action history.
- Add responsive case list/search/status/my-work filters, detail/action forms and timeline; retain the phase 1 task screen.
- Add live G01 verification, HTTP permission/engine mapping tests, four-role browser scenario and phase 2 learning/demo guide.
- Add a bounded Windows helper for the observed stale Docker runtime socket issue; preserve data volumes.

- Add phase 1 web/API workspace, local Compose services and generated demo realm.
- Add JWT verification/current membership checks and one engine-backed task flow.
- Add API/auth tests, live integration verification, browser test and CI workflow.
- Add setup/architecture/learning guide and initial OpenAPI contract.

Full-stack acceptance requires the live integration and browser suites to pass; see `docs/PHASE-1.md`.
