# BÀN GIAO TOÀN BỘ CHỨC NĂNG SCHOOLOPS

Ngày lập: **27/11/2026** · Ngôn ngữ: Tiếng Việt · Phạm vi: mã nguồn và tài liệu trong checkout `sirocco-schoolops`.

## 1. Thông tin bản bàn giao

| Nội dung | Giá trị |
| --- | --- |
| Sản phẩm | Sirocco SchoolOps — vận hành cơ sở vật chất và nguy cơ vật lý trong trường |
| Phiên bản package gốc | `0.2.0-rc.7` |
| Commit đối chiếu trước khi thêm tài liệu này | `c2dae7afdb4bba2d2191923f3bbd46c11b5865ad` |
| Core được ghim trong `infra/core-dependency.json` | `0.1.0-rc.9`, source `b4f3cc4e0f09b65e13eebb245f2c2bd2cb554a89` |
| Gói nghiệp vụ mới có trong source | G01 `4.0.0`, G03 `3.0.0` |
| Module đã ngừng | G02 — không còn chức năng quan trắc vận hành |
| Bên bàn giao / bên nhận / người phụ trách | Điền khi ký nhận |
| Deployment, source SHA và image thực tế khi tiếp nhận | Ghi từ môi trường nhận; không suy ra từ phiên bản package |

**Cách đọc trạng thái:** “Có trong source” là đã có mã thực hiện; “có điều kiện” là cần đúng gói, quyền hoặc dịch vụ phụ thuộc; “chờ nghiệm thu” là chưa có đủ bằng chứng nghiệm thu người dùng/triển khai thực tế. Tài liệu này được lập bằng rà soát source và tài liệu nội bộ, không phải biên bản chạy lại hệ thống ngày 27/11/2026.

Gói đang hoạt động phải kiểm tra tại deployment. Cài sạch, bản nâng cấp và dữ liệu thử có thể dùng gói khác nhau. Kích hoạt gói mới chỉ áp dụng cho hồ sơ mới; hồ sơ cũ giữ phiên bản đã ghim.

## 2. Phạm vi tổng thể

| Nhóm | Chức năng bàn giao | Trạng thái / điều kiện |
| --- | --- | --- |
| Truy cập | Trang giới thiệu, đăng nhập SSO, không gian theo vai trò, kiểm tra quyền hiện hành | Có trong source; cần Identity Core |
| G01 | Báo hỏng, xác minh, bổ sung, điều phối, giao/nhận việc, sửa chữa, nghiệm thu, đóng | Có; chức năng nâng cao phụ thuộc phiên bản gói |
| G01 v4 | SLA, chờ xử lý, dự toán, chi phí thực tế, duyệt lại, ảnh hưởng sử dụng | Có trong gói `g01@4.0.0` |
| G03 | Phản ánh nguy cơ vật lý, phân loại, xử lý, nghiệm thu, ACL, ghi chú nội bộ, access log | Có; chỉ người có quan hệ/quyền trên từng hồ sơ |
| Hồ sơ và tệp | Danh sách, bộ lọc, tiến trình, lịch sử, bằng chứng gắn task, quét virus | Có; scanner/Core phải đáp ứng |
| Danh mục | Cơ sở, tòa, tầng, phòng, ảnh, tài sản, kiểm kê, bảo trì | Có; một số quản trị tòa/tầng còn thiếu |
| QR | Xem/in QR theo phòng và tập phòng đang lọc, điền phòng sau đăng nhập | Có; sử dụng tại trường cần URL điện thoại truy cập được |
| Thông báo | Inbox G01, đánh dấu đã đọc, email, delivery/retry/dead-letter/redrive | Có; email mặc định tắt, redrive cần grant riêng |
| Báo cáo | Tổng quan theo quyền, danh sách nguồn, phân tích G01, xuất hồ sơ G01 | Có; số liệu phụ thuộc dữ liệu và cỡ mẫu |
| Quản trị | Gói nghiệp vụ, routing/tổ, lịch phản hồi/SLA, giám sát, email contacts | Có; cần admin hiện hành |
| Admin riêng | `/admin.html`, tổng quan, vận hành, email, gói, danh mục, tài khoản | Có trong source; trang tài khoản có phụ thuộc riêng |
| Quản lý tài khoản | Tạo, gán vai trò/tổ, khóa/mở, thử lại đồng bộ qua Core | **Có điều kiện, chưa có trong Core được ghim**; xem mục 12 |
| Vận hành kỹ thuật | Worker, outbox, đối soát, backup/restore cặp, đóng gói và kiểm chứng | Có công cụ; phải chạy gate trên đúng cặp source |

SchoolOps hiện hướng tới môi trường thử/pilot. Chưa có cơ sở để coi tài liệu này là xác nhận sẵn sàng production, nghiệm thu chính sách SIU hoặc cam kết sức chịu tải.

## 3. Kiến trúc và thành phần bàn giao

Luồng chính: **Trình duyệt → gateway SchoolOps → API SchoolOps → connector Core → workflow/kho tệp/scanner**. Đăng nhập sử dụng Keycloak do Core quản lý.

| Thành phần | Trách nhiệm |
| --- | --- |
| `apps/web` | Giao diện người dùng, admin, hồ sơ, danh mục, QR, inbox |
| `apps/api` | Quy tắc nghiệp vụ, kiểm quyền, hồ sơ, bằng chứng, báo cáo và API quản trị |
| `apps/api/src/worker.ts` | Thực thi/đối soát command, xử lý nền, quét tệp và delivery thông báo |
| PostgreSQL SchoolOps | Hồ sơ, sự kiện, gói, revision, membership, ACL, audit, delivery và danh mục |
| Sirocco Core | Identity, Foundation API, connector, workflow và dịch vụ tệp |
| Flowable | Thực thi workflow đã triển khai |
| SeaweedFS/S3 | Lưu đối tượng tệp; tách trạng thái kiểm dịch/sạch theo cơ chế Core |
| ClamAV | Quét tệp trước khi được sử dụng |
| `packs/` | Manifest, schema, workflow, policy của từng phiên bản G01/G03 |
| `infra/`, `scripts/`, `data/` | Cấu hình, thao tác vận hành, import và nguồn dữ liệu |

Core chạy độc lập trong repo/deployment riêng. Thư viện `@sirocco/core` dùng tarball được khóa integrity; không thay thế kết nối dịch vụ runtime. Không gian kiểm nền tảng trong SchoolOps không phải công cụ quản trị toàn bộ Core. Chi tiết: [ARCHITECTURE.md](ARCHITECTURE.md), [CONNECTED-CORE.md](CONNECTED-CORE.md).

## 4. Vai trò và nguyên tắc quyền

| Vai trò | Trách nhiệm và phạm vi chính |
| --- | --- |
| `reporter` | Tạo G01, theo dõi hồ sơ của mình, bổ sung/rút theo trạng thái, xem kết quả |
| `coordinator` | Nhận hồ sơ trong tổ, xác minh, yêu cầu bổ sung, giao/chuyển người, theo dõi hạn và ảnh hưởng |
| `technician` | Nhận việc được giao hoặc việc của tổ đủ điều kiện; chẩn đoán, sửa, chờ, dự toán, bằng chứng, gửi nghiệm thu |
| `approver` | Duyệt dự toán theo phân công/hạn mức; nghiệm thu hoặc trả xử lý; độc lập với người sửa |
| `safety_reporter` | Tạo và theo dõi G03 theo quan hệ/ACL |
| `safety_officer` | Tiếp nhận, phân công, xử lý/nghiệm thu G03 theo task và ACL |
| `admin` | Quản trị gói, danh mục, cấu hình tiếp nhận, vận hành và người nhận email |
| Notification operator | Có grant `can_view`/`can_redrive` riêng để xem hàng lỗi hoặc redrive; không tự có từ role admin |
| Operator hạ tầng | Vận hành host, Docker, database, backup, secret; là trách nhiệm hạ tầng riêng |

Quyền được kiểm tra theo membership đang hoạt động, vai trò hiện hành, tổ, người được giao, trạng thái và task. JWT cũ hoặc việc biết ID không tự tạo quyền. Admin kỹ thuật không mặc định đọc G01/G03 hoặc tải bằng chứng.

`safety` và `safety_reviewer` là **tên tài khoản demo**, cùng dùng role `safety_officer`; không phải hai role realm độc lập. Các role G02 lịch sử không cấp quyền tác nghiệp G01/G03. Chi tiết: [ROLE-CATALOG.md](ROLE-CATALOG.md).

## 5. Truy cập, điều hướng và trải nghiệm dùng chung

- Trang trước đăng nhập giới thiệu không gian nghiệp vụ và cách phối hợp; không công khai dữ liệu hồ sơ.
- Đăng nhập qua Identity Core, vào không gian phù hợp quyền; hiển thị người dùng và vai trò.
- G01/G03 có danh sách hồ sơ và tổng quan; tìm kiếm, lọc trạng thái, công việc của tôi, làm mới và bỏ lọc.
- Mở hồ sơ có màn chi tiết, tiến trình, người phụ trách và bước tiếp theo; liên kết có `view`/`case`, hỗ trợ tải lại và Back của trình duyệt.
- Biểu mẫu báo mới giữ bản nháp trong phiên khi đóng; không coi đây là cam kết lưu offline hoặc đồng bộ nhiều thiết bị.
- Trên điện thoại có menu không gian và bộ lọc thu gọn; hỗ trợ focus, bàn phím và giảm chuyển động theo thiết bị.
- Giao diện biểu diễn lỗi, thời gian chờ 429 và trạng thái chờ đối soát. Khi chưa rõ kết quả, làm mới hồ sơ trước khi gửi lại.
- Các màn có bảo vệ dữ liệu chưa lưu; quyền bị thu hồi phải làm mất khả năng tiếp tục đọc/thao tác dữ liệu đó.

Hướng dẫn thao tác: [USER-GUIDE.md](USER-GUIDE.md).

## 6. G01 — cơ sở vật chất

### 6.1. Tạo báo sự cố

Người báo chọn cơ sở/tòa/tầng/phòng, nhập tiêu đề/mô tả và mức ưu tiên đề xuất. Có thể chọn nhóm **Điều hòa**, **Máy chiếu**, **Máy tính & loa** và gắn tài sản kiểm kê nếu đã biết. Nhóm thiết bị được lưu riêng, không tạo tài sản kiểm kê giả. Đổi phòng đặt lại lựa chọn thiết bị.

Danh mục mặc định ưu tiên phòng từ nguồn hiện hành; có lựa chọn gồm phòng demo/lịch sử. Tài sản ngừng sử dụng không được gắn vào báo hỏng mới; hồ sơ cũ vẫn giữ liên kết. QR điền sẵn phòng, người dùng xác nhận và tự gửi.

Khóa chống gửi trùng giữ cùng hồ sơ khi lặp đúng yêu cầu. Khi cả tuyến thiết bị, phòng và mặc định đều thiếu điều phối viên hoạt động, hệ thống từ chối gửi và giữ bản nháp để thử lại sau khi bổ sung người.

### 6.2. Tuyến tiếp nhận và điều phối

1. Hệ thống chọn tổ theo thứ tự **thiết bị → phòng → tuyến mặc định**, kiểm tra có điều phối viên hoạt động và ghi tuyến đã chọn/bỏ qua.
2. Điều phối viên thuộc tổ nhận giữ hồ sơ; tiếp nhận hoặc trả bổ sung có lý do.
3. Người báo bổ sung và gửi lại khi hồ sơ ở bước cho phép.
4. Điều phối viên giao kỹ thuật viên hoặc tổ xử lý, người nghiệm thu và hạn hoàn thành.
5. Kỹ thuật viên nhận việc; việc chưa có người giữ chỉ nhận được nếu thuộc tổ phù hợp.
6. Cho phép chuyển điều phối/kỹ thuật viên/người duyệt theo quyền và trạng thái; lưu lý do và lịch sử.

Tổ cũ mất điều phối viên vẫn giữ các hồ sơ đang mở. Admin xem số hồ sơ tồn và bổ sung người; không tự chuyển toàn bộ hồ sơ sang tổ khác. Xóa thành viên khỏi tổ có hiệu lực với quyền điều phối của tổ đó.

### 6.3. Xử lý, chờ và hoàn tất

Luồng chuẩn: **Báo mới → Xác minh → Giao việc → Nhận việc → Xử lý → Gửi nghiệm thu → Phê duyệt và đóng**.

| Tình huống | Hành vi |
| --- | --- |
| Trả thông tin | Quay về người báo; lý do hiển thị trong hồ sơ |
| Chẩn đoán và sửa | Kỹ thuật viên lưu chẩn đoán, phương án, biện pháp và kết quả theo gói |
| Chờ | Ghi lý do, chủ việc, ngày xem lại; có thể tiếp tục xử lý |
| Đổi kỹ thuật viên khi chờ | Chuyển chủ việc chờ và giữ lịch sử |
| Gửi nghiệm thu | Kiểm task, bằng chứng sạch của vòng hiện tại và điều kiện chi phí |
| Trả xử lý | Có lý do, tạo vòng sửa/task mới; cần bằng chứng hợp lệ của vòng mới |
| Nghiệm thu | Người được phân công kiểm chức năng, xác nhận bên nhận bàn giao rồi đóng |
| Rút | Người báo được rút trước khi giao việc theo policy |
| Không xác nhận được lỗi | Điều phối đóng với kết quả riêng |
| Trùng | Liên kết hồ sơ gốc; không tính như một sự cố đã sửa độc lập |
| Tái phát | Tạo hồ sơ mới liên kết ca đã sửa, giữ lịch sử cũ |
| Kết thúc do dự toán bị từ chối | Điều phối ghi lý do, đóng chưa xử lý khi đủ điều kiện; không tăng số đã khắc phục |

Người sửa không được tự nghiệm thu. Trạng thái cuối chỉ xác nhận sau khi Core phản hồi/đối soát thành công; “đang xác nhận” không tương đương hoàn tất.

### 6.4. Dự toán và chi phí G01 v4

- Kỹ thuật viên gửi dự toán có số tiền, phạm vi, lý do; mỗi bản có revision/hash và chính sách đi kèm.
- Người duyệt phải đang được giao, còn quyền, không xung đột với người lập/người ghi chi phí liên quan.
- Quyết định dẫn đúng revision/hash/số tiền; các bản và quyết định cũ tiếp tục nằm trong sổ.
- Lưu chi phí thực tế riêng. Vượt số tiền hoặc đổi phạm vi đã duyệt yêu cầu dự toán mới bao gồm khoản thực tế trước khi nghiệm thu.
- Nếu cấu hình `SIROCCO_G01_APPROVAL_LIMITS_JSON`, người duyệt phải có hạn mức đủ; bằng đúng số tiền được chấp nhận. Không có cấu hình thì dùng phân công/vai trò, không suy ra hạn mức của trường.
- Hồ sơ thiếu người duyệt hợp lệ xuất hiện ở bộ lọc **Cần chỉ định người duyệt**. Điều phối đổi người mà giữ task và revision/hash hiện tại.

### 6.5. SLA và ảnh hưởng sử dụng

- Lịch phản hồi và hoàn thành là hai đồng hồ riêng; ghim phiên bản theo hồ sơ, dùng giờ Việt Nam.
- Lịch mẫu được mô tả trong tài liệu nghiệp vụ: thứ hai–thứ sáu 08:00–17:00; mức thường/cao/khẩn có thời gian phản hồi 480/120/30 phút làm việc. Cấu hình thực tế phải kiểm tra tại deployment; lịch mẫu chưa có ngày nghỉ lễ.
- Chờ chỉ dừng đồng hồ hoàn thành khi lý do nằm trong policy đã ghim; giữ các vi phạm đã xảy ra khi thay ưu tiên, đổi người hoặc kéo dài do chờ.
- Có danh sách nhắc phản hồi/SLA tới hạn theo quyền.
- Điều phối ghi hạn chế sử dụng ở cấp phòng/thiết bị, biện pháp tạm, chủ việc và ngày xem lại.
- Gỡ hạn chế cần xác nhận riêng; đóng một ca không tự làm phòng hết hạn chế nếu còn ca khác.
- Phản ánh trùng được tổng hợp theo sự cố; thiếu mốc ảnh hưởng trả thời lượng chưa biết, không đổi thành 0.
- Cổng danh mục chỉ cho xem tình trạng tổng hợp; lý do, hồ sơ và lịch sử phải đọc qua quyền G01. Không có hạn chế đang ghi nhận không đồng nghĩa xác nhận an toàn.

Chi tiết: [G01-V4.md](G01-V4.md), [OPERATIONS-V4-QR-SMTP.md](OPERATIONS-V4-QR-SMTP.md).

## 7. G03 — nguy cơ vật lý và truy cập hạn chế

1. Người có `safety_reporter` tạo phản ánh nguy cơ vật lý, chọn loại và mức khẩn.
2. Cán bộ có `safety_officer` và quyền trên hồ sơ phân loại, ghi biện pháp ban đầu; ca khẩn yêu cầu xác nhận liên hệ đầu mối trực theo gói.
3. Tiếp nhận hoặc trả bổ sung; giao người xử lý/người nghiệm thu đủ quyền.
4. Người xử lý nhận việc, ghi kết quả, tải bằng chứng sạch và gửi nghiệm thu.
5. Người được giao nghiệm thu phê duyệt hoặc trả làm lại theo task và nguyên tắc độc lập.

G03 kiểm ACL/quan hệ từng hồ sơ và từng tệp; cùng role chưa đủ để đọc hồ sơ khác. Có ghi chú nội bộ dành cho cán bộ trong phạm vi và nhật ký truy cập giới hạn theo quyền. Thông báo G03 chỉ dẫn tới hồ sơ còn được phép đọc. Tài khoản G01 hoặc admin chỉ biết ID vẫn không được truy cập.

Gói mới trong source là `g03@3.0.0`, adapter `safety-v3`; hồ sơ cũ tiếp tục gói đã ghim. Quy trình khẩn và đầu mối thực tế cần nhà trường xác nhận. Demo dùng tình huống trung tính, không nhập danh tính/nội dung cá nhân thật. Tham khảo [PHASE-6.md](PHASE-6.md), manifest trong `packs/g03/v3/` và [ROLE-CATALOG.md](ROLE-CATALOG.md).

## 8. Hồ sơ, lịch sử và bằng chứng

| Chức năng | Quy tắc bàn giao |
| --- | --- |
| Danh sách và chi tiết | Áp dụng cùng phạm vi quyền; có tiến độ, người phụ trách, hành động và lịch sử |
| Timeline | Ghi sự kiện, người thao tác, thời điểm, nội dung/revision tương ứng |
| Upload | PNG/JPEG/PDF/TXT đúng nội dung, tối đa 10 MB; policy gói có thể chặt hơn |
| Chọn tệp | Chọn/kéo thả, đổi/bỏ; ảnh có xem trước trên thiết bị; hỗ trợ dán ảnh khi focus đúng khung |
| Trạng thái quét | Chờ/lỗi/nhiễm không đủ điều kiện sử dụng; chỉ tệp sạch được tải xuống/dùng |
| Thư viện ảnh | Thumbnail, xem lớn, thử tải lại, đóng bằng nút hoặc Esc |
| Ràng buộc task | Bằng chứng thuộc hồ sơ và lần xử lý hiện tại; tệp vòng trước không tự đáp ứng vòng mới |
| Gửi nghiệm thu | Ghim biên nhận tệp và dữ liệu cần thiết để đối soát; G01 v2 trở lên có yêu cầu ảnh theo policy |
| Tải tệp | Kiểm lại quyền hồ sơ/tệp và trạng thái sạch, kể cả có đường dẫn/ID cũ |
| Xuất G01 | Endpoint xuất hồ sơ theo quyền; phải kiểm định dạng/nội dung của phiên bản thực tế trước tích hợp ngoài |

Xem [CASE-EVIDENCE.md](CASE-EVIDENCE.md), [PHASE-3.md](PHASE-3.md). Việc chọn hoặc xem trước tệp chưa phải đã tải lên; phải thực hiện thao tác tải và chờ quét.

## 9. Cơ sở, phòng, tài sản, QR và bảo trì

### 9.1. Danh mục cơ sở/phòng

- Tra cứu cơ sở, tòa, tầng, phòng/không gian, ảnh và thông tin có trong nguồn; tìm phòng theo mã/tên/tòa/tầng, hỗ trợ không dấu.
- Nguồn phòng hiện hành là `data/surveys/room.txt`; hướng dẫn tại thời điểm rà soát ghi **78 phòng có mã**, không còn khu vực thiếu mã. Các số 71 phòng trong tài liệu ngày cũ là dữ liệu lịch sử.
- Tầng lấy theo nguồn: hầm, trệt, M, tầng số, thượng; không suy tầng từ mã. Ví dụ `DOA501` thuộc tầng thượng.
- Phân biệt mã hiển thị và ID nội bộ; alias giữ tham chiếu hồ sơ/tài sản/routing cũ. Xung đột alias làm rollback.
- Nhập CSV qua preview rồi commit cùng dữ liệu và `previewToken`; tối đa 150 dòng, CSV dưới 64 KB. Preview cũ trả 409 khi dữ liệu đích thay đổi.
- Cho phép phòng thiếu tên; dòng chỉ có mã giữ tên đã bổ sung. Thiết bị phải có cả mã và tên hoặc cùng để trống.
- Đồng bộ nguồn có transaction, advisory lock, checksum; nhiều API khởi động không tạo trùng. Bỏ dòng khỏi nguồn không tự xóa dữ liệu cũ.
- Không tự sinh sức chứa, đơn vị, công năng hoặc kiểm kê chưa biết. Dữ liệu có cấu trúc hợp lệ vẫn cần người có thẩm quyền xác minh hiện trạng.

Quy trình cập nhật nguồn:

```powershell
pnpm siu:rooms:prepare
pnpm siu:rooms:verify
pnpm siu:rooms:audit
```

Sau đó build/triển khai API và web cùng phiên bản. Nếu cập nhật tên qua import, cập nhật nguồn tương ứng để phần danh mục công khai sau build nhất quán. Xem [hướng dẫn danh mục phòng](../data/institutions/siu-rooms.README.md).

### 9.2. Tài sản và kiểm kê

- Tìm theo mã/tên/mã kiểm kê/serial; lọc cơ sở, tòa, phòng, nhóm, trạng thái và đến hạn bảo trì; danh sách phân trang.
- Hồ sơ gồm mã kiểm kê, nhóm, đơn vị, hãng, model, serial, ngày mua, bảo hành, nguyên giá, mức quan trọng, tình trạng và lịch bảo trì.
- Admin lập hồ sơ chi tiết và cập nhật tình trạng/lịch với lý do; revision chống ghi đè đồng thời, audit trước/sau.
- Người có quyền xem tài sản đọc được thông tin theo phạm vi; nguyên giá và chi phí bảo trì chỉ trả cho admin.
- Phân biệt thiết bị có trong danh mục với tài sản đã có hồ sơ kiểm kê; không tự giả định mọi thiết bị đều đủ thông tin vòng đời.

### 9.3. Biên bản bảo trì

Admin ghi ngày đã thực hiện, ngày tiếp theo, nội dung và chi phí nếu biết. Mỗi biên bản thêm vào lịch sử, cập nhật lịch tài sản và audit trong cùng transaction. Chặn ngày thực hiện ở tương lai, trước ngày mua hoặc trước lần bảo trì gần nhất. Revision và khóa chống gửi trùng bảo vệ thao tác đồng thời/thử lại. Chi phí chưa biết giữ trạng thái chưa biết.

### 9.4. QR phòng

Mở **Cơ sở & thiết bị → Phòng & không gian** để xem QR hoặc **In QR các phòng đang lọc**. Lọc tòa/tầng trước khi in. URL có dạng `/?view=g01&report=new&room=ID_NOI_BO`, không chứa token hoặc nội dung hồ sơ.

Người quét đăng nhập, hệ thống đối chiếu phòng rồi điền sẵn; không tự gửi sự cố. Đổi tên không làm đổi ID. Trước khi in dùng thật, đặt địa chỉ ứng dụng mà điện thoại truy cập được và cấu hình OIDC phù hợp. `localhost:3001` chỉ có ý nghĩa trên chính máy đang chạy; thử QR trên điện thoại vật lý tại trường vẫn cần nghiệm thu riêng.

## 10. Thông báo trong ứng dụng và email

### 10.1. Inbox G01

Có danh sách thông báo, số chưa đọc, chi tiết, đánh dấu đã đọc và mở hồ sơ liên quan. Inbox kiểm lại membership/quyền hiện tại; thu hồi quyền không được tiếp tục lộ nội dung cũ. Không dùng việc có notification thay cho quyền đọc hồ sơ.

Delivery tách theo kênh, có lease, retry/backoff, số lần thử và dead-letter. Workflow thành công không đồng nghĩa email đã gửi. Worker cần hoạt động để dispatch và phục hồi lượt xử lý bị gián đoạn.

### 10.2. Email G01

| Người nhận | Sự kiện |
| --- | --- |
| Kỹ thuật viên | Giao việc đủ điều kiện |
| Người báo | Tiếp nhận hồ sơ, yêu cầu bổ sung, đóng hồ sơ |

SMTP mặc định tắt. Admin ghi địa chỉ đã được xác nhận và sự đồng ý nhận thư; thay đổi có revision/audit, không tự bật consent. Worker kiểm lại quyền, membership, quan hệ hồ sơ và opt-in ngay trước gửi.

Email chỉ chứa loại cập nhật, mã hồ sơ, thời điểm và URL yêu cầu đăng nhập; không chứa tiêu đề, mô tả, bằng chứng hoặc token. Cấu hình qua `SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD`, `APP_PUBLIC_ORIGIN`. Khi không dùng TLS trực tiếp, STARTTLS là bắt buộc; chỉ hộp thư local được chỉ định mới có ngoại lệ không mã hóa.

Biên bản ngày 18/11 ghi SIU local dùng **Mailpit**, giao diện `http://localhost:18025`, chưa gửi relay Internet. Đây là thông tin lịch sử, cần kiểm lại khi nhận máy. Không coi thư đến Mailpit là chứng minh đã gửi email thật.

### 10.3. Xử lý delivery lỗi

Operator được grant riêng xem stats/dead-letter và redrive với lý do cùng idempotency key. Lỗi chắc chắn chưa gửi được có retry giới hạn. Kết quả SMTP không xác định chuyển dead-letter để đối soát; `Message-ID` ổn định không bảo đảm exactly-once.

Với `SMTP_DELIVERY_UNCERTAIN`, kiểm tra hộp thư trước khi redrive và gửi `acceptDuplicateRisk: true`; quyết định được audit. Chi tiết tại [OPERATIONS-V4-QR-SMTP.md](OPERATIONS-V4-QR-SMTP.md). [SPRINT-A-NOTIFICATIONS.md](SPRINT-A-NOTIFICATIONS.md) giữ lịch sử giai đoạn đầu, không dùng các giới hạn cũ của sprint để phủ nhận SMTP đã được bổ sung sau đó.

## 11. Tổng quan, phân tích và giám sát

### 11.1. Báo cáo nghiệp vụ

- Tổng tất cả/đang mở/quá hạn/hoàn thành theo quyền hiện hành; chọn số/chú giải để mở danh sách nguồn.
- Quá hạn là tập có thể nằm trong đang mở, không cộng hai nhóm thành tổng riêng.
- Phân tích G01 theo kỳ, kết quả xử lý, bước chờ, người đang giữ việc và ảnh hưởng sử dụng; truy ngược hồ sơ nguồn theo quyền.
- Tách đã khắc phục khỏi từ chối, trùng, rút và đóng chưa xử lý; dữ liệu batch kỹ thuật `technical-*` được tách khỏi báo cáo vận hành mặc định.
- Trung vị/P95 thời gian chờ chỉ hiện khi có ít nhất năm hồ sơ khác nhau có mốc ở bước đó. Thiếu mốc không biến thành thời lượng 0.
- Đối soát số liệu phải dùng cùng account, bộ lọc, kỳ và thời điểm; mỗi vai trò có thể thấy tổng khác nhau.

### 11.2. Giám sát kỹ thuật

Admin xem nhịp worker, dung lượng database, thời gian truy vấn, kết nối/pool wait, hàng command, quét tệp và delivery theo kênh. Màn giám sát làm mới 15 giây khi mở, tránh polling chồng.

Ngưỡng chẩn đoán ban đầu: worker quá 20 giây, command bị chặn/hàng đợi quá 120 giây, scan lỗi hoặc delivery dead-letter. Các ngưỡng này chưa phải SLO trường đã duyệt.

`/api/operations/status` trả JSON; `/api/operations/metrics` trả Prometheus text, đều cần admin hiện hành. Chỉ tổng hợp nghiệp vụ G01, không trả nội dung/ID hay số liệu G03 cho technical admin. Chưa có triển khai bổ sung Prometheus/Grafana hoặc đầu nhận cảnh báo bên ngoài chỉ bằng việc có endpoint metrics.

## 12. Quản trị, gói và tài khoản

### 12.1. Giao diện admin

| Địa chỉ | Mục đích |
| --- | --- |
| `/admin.html?view=admin-overview` | Tổng quan quản trị |
| `/admin.html?view=admin-operations` | Dịch vụ, cảnh báo và hàng đợi |
| `/admin.html?view=admin-email` | Tìm/lọc và cập nhật người nhận email |
| `/admin.html?view=admin-packs` | Kiểm tra, nạp, kích hoạt và lịch sử gói |
| `/admin.html?view=admin-catalog` | Danh mục cơ sở, tầng, phòng và tài sản |
| `/admin.html?view=admin-accounts` | Tài khoản, phụ thuộc Core ở mục 12.3 |

Giao diện cũ tại `/?view=operations`, `/?view=packs`, `/?view=campus` vẫn được giữ. Admin riêng dùng cùng xác thực và quyền backend, có xử lý revision, thay đổi chưa lưu và quyền bị thu hồi. Xem [ADMIN-UI-V2.md](ADMIN-UI-V2.md).

### 12.2. Gói và cấu hình G01

- Validate gói trước khi install; chỉ activate phiên bản hợp lệ, xem lịch sử validation/activation.
- Hồ sơ ghim pack/schema/workflow/adapter/policy; không chuyển hồ sơ cũ sang gói mới chỉ bằng activation.
- Admin cấu hình tổ, thành viên, routing thiết bị/phòng/mặc định; xem tổ thiếu điều phối và hồ sơ tồn.
- Cấu hình lịch phản hồi và SLA theo API/policy hỗ trợ; các chính sách này phải được đơn vị nghiệp vụ phê duyệt trước áp dụng thật.
- `SIROCCO_G01_BOOTSTRAP_VERSION=4.0.0` chỉ chọn gói khi chưa có G01 hoạt động, không tự nâng gói đã active.
- `SIROCCO_ENABLED_PACKS` mặc định `g01,g03`; chuỗi rỗng tắt hai không gian, cần tái khởi động API/worker đúng cấu hình.
- Tắt gói giữ dữ liệu/process; worker vẫn đối soát command đã nhận và kiểm dịch tệp đang chờ. Bật lại để tiếp tục.
- G02 luôn bị retirement, cấu hình cũ không bật lại; ID gói không hợp lệ làm API từ chối khởi động.

Tham khảo [BUSINESS-MODULES.md](BUSINESS-MODULES.md), [PHASE-4.md](PHASE-4.md).

### 12.3. Quản lý tài khoản — có điều kiện

Source SchoolOps có màn/API tạo tài khoản, gán vai trò/tổ, khóa/mở và thử lại đồng bộ qua Core. **Core identity management liên quan đang chờ leader Core review; manifest hiện tại chưa có API này. Không ghi nhận chức năng đã sẵn sàng chỉ bằng việc thấy màn hình.**

Khi có cặp Core phù hợp, chức năng yêu cầu admin ở cả SchoolOps/Core, connector có scope `identity.manage` và Core đã cấu hình service account. SchoolOps không nhận mật khẩu quản trị Keycloak hoặc tự gọi Keycloak Admin REST.

Luồng dự kiến theo implementation: tạo danh tính ở trạng thái khóa → đồng bộ membership/role/tổ → Core xác nhận → mở theo yêu cầu. Người mới bắt buộc đổi mật khẩu lần đầu; mật khẩu ban đầu ít nhất 12 ký tự. Yêu cầu có intent/UUID bền vững để thử lại; lỗi mạng không được làm tài khoản chưa xác nhận hoạt động.

Không tự liên kết tài khoản cũ vì trùng username, không sửa credential cũ, không tự bật email consent/đánh dấu email xác minh, không tự tạo ACL G03. Chặn tự đổi quyền/khóa bản thân và bảo vệ admin hoạt động cuối cùng. Điều phối/kỹ thuật viên cần tổ theo luồng quản lý này.

Điều kiện hoàn tất bàn giao phần này: Core được review/phát hành → pin đúng cặp → cấu hình scope/service account → kiểm tạo/đổi quyền/khóa, JWT cũ, retry và audit. Nguồn chuẩn: [ACCOUNT-ADMIN.md](ACCOUNT-ADMIN.md), [ACCOUNT-PERMISSION-FLOW.md](ACCOUNT-PERMISSION-FLOW.md).

## 13. API chính để tiếp quản kỹ thuật

Các đường dưới là đường ứng dụng, chủ yếu cần xác thực và quyền nghiệp vụ. Payload, header và điều kiện chi tiết phải đối chiếu [openapi.yaml](openapi.yaml) cùng router hiện tại; các phần mới có thể chưa được phản ánh đầy đủ trong OpenAPI.

| Nhóm | Endpoint chính |
| --- | --- |
| Nhận diện/cấu hình | `GET /api/institution`, `GET /api/schoolops/config` |
| G01/G03 | `GET/POST /api/{g01,g03}/cases`, `GET /api/{g01,g03}/cases/:id`, `POST /api/{g01,g03}/cases/:id/actions` |
| Danh mục theo gói | `GET /api/{g01,g03}/catalog` |
| Bằng chứng | `GET/POST /api/{g01,g03}/cases/:id/evidence`, `GET /api/{g01,g03}/cases/:id/evidence/:evidenceId/download` |
| Báo cáo theo gói | `GET /api/{g01,g03}/reports` |
| Xuất G01 | `GET /api/g01/cases/:id/export` |
| Routing G01 | `GET/POST /api/g01/routing`, `POST /api/g01/routing/teams` |
| Lịch và nhắc hạn | `POST /api/g01/routing/response-policy`, `POST /api/g01/routing/sla-policy`, `GET /api/g01/response-reminders`, `GET /api/g01/sla-reminders` |
| Nhập danh mục | `POST /api/g01/catalog/import` — preview/commit |
| Ảnh hưởng | `GET/POST /api/g01/cases/:id/impact`, `GET /api/campus/usage` |
| Phân tích G01 | `GET /api/g01/analytics`, `GET /api/g01/analytics/cases` |
| Nội bộ G03 | `GET/POST /api/g03/cases/:id/internal-notes`, `GET /api/g03/cases/:id/access-log`, `GET /api/g03/notifications` |
| Inbox G01 | `GET /api/g01/notifications`, `GET /api/g01/notifications/:id`, `POST /api/g01/notifications/:id/read` |
| Operator thông báo | `GET /api/notification-operations/stats`, `GET /api/notification-operations/dead-letter`, `POST /api/notification-operations/:id/redrive` |
| Campus/tài sản | `GET /api/campus/catalog`, `GET /api/campus/assets`, `PATCH /api/campus/assets/:id`, `PUT /api/campus/assets/:id/details` |
| Bảo trì | `GET/POST /api/campus/assets/:id/maintenance` |
| Gói | `GET /api/packs`, `POST /api/packs/validate`, `POST /api/packs/install`, `POST /api/packs/:id/:version/activate` |
| Vận hành | `GET /api/operations/runtime`, `GET /api/operations/status`, `GET /api/operations/metrics` |
| Email contacts | `GET /api/operations/email-contacts`, `PUT /api/operations/email-contacts/:id` |
| Tài khoản có điều kiện | `GET/POST /api/admin/accounts`, `POST /api/admin/accounts/retry` |
| G02 | `/api/g02/*` trả HTTP 410 `PACK_RETIRED` |

Action ghi phải tuân thủ task, revision, idempotency và policy của gói. Không hard-code action từ một phiên bản gói cho tất cả hồ sơ.

## 14. Cài đặt, khởi động và cấu hình

### 14.1. Điều kiện và lệnh cơ bản

Theo repository: Node.js từ `22.16.0`, pnpm `11.25.0`, Git, GitHub CLI và Docker Compose từ `2.24.4`; xem `.nvmrc` và [INSTALL.md](INSTALL.md). Cần quyền tải dependency Core theo manifest. Docker Desktop Windows dùng Linux containers.

Tại thư mục SchoolOps:

```powershell
# Cài lần đầu, có chuẩn bị Core, dependency và seed demo SIU
pnpm siu:setup

# Các lần vận hành tiếp theo
pnpm siu:status
pnpm siu:up
pnpm siu:stop
```

Nếu PowerShell chặn `pnpm.ps1`, dùng `pnpm.cmd`. `siu:setup` là quy trình cài/seed demo, không phải quy trình nhập dữ liệu vận hành thật; với checkout đã có dữ liệu dùng `siu:up` theo hướng dẫn.

URL SIU local trong tài liệu là `http://localhost:3001`; deployment connected khác có thể dùng cổng khác. Địa chỉ được bàn giao phải lấy từ `siu:status` và cấu hình thực tế.

Tài khoản demo: `reporter`, `coordinator`, `technician`, `approver`, `safety_reporter`, `safety`, `safety_reviewer`, `admin`. Mật khẩu lấy giá trị `DEMO_PASSWORD` tại môi trường; không sao chép secret vào tài liệu. Mở `SIU.code-workspace` để làm việc cùng hai repo. `pnpm dev` chỉ mở Vite, API/Core vẫn cần chạy đúng cấu hình.

### 14.2. Các nhóm cấu hình cần bàn giao riêng

| Nhóm | Nội dung cần xác nhận |
| --- | --- |
| Deployment | Tên Compose project app/Core, cổng, URL, network/link, overlay đang dùng |
| Core/Identity | Issuer, audience/client, connector URL, scope và credential server |
| Database/tệp | Kết nối SchoolOps, Core, Identity, engine; namespace/volume và quyền truy cập |
| Nghiệp vụ | Gói active, `SIROCCO_ENABLED_PACKS`, routing, tổ, lịch, SLA, hạn mức dự toán |
| Thông báo | `NOTIFICATION_*`, worker/in-app, lease/retry, grant operator |
| Email | `SMTP_*`, `APP_PUBLIC_ORIGIN`, consent/người nhận, Mailpit hoặc relay thật |
| Tài khoản | Core có API identity management hay chưa, scope `identity.manage`, service account |
| Backup | Nơi lưu, lịch, passphrase ngoài archive, retention, người thực hiện và diễn tập |

Giữ `.env`, credential, token, generated config, backup và report chứa phiên đăng nhập ngoài Git/source bàn giao công khai. Đối chiếu `.env.example`; không giả định một file ví dụ chứa toàn bộ cấu hình của mọi overlay.

## 15. Vận hành, xử lý lỗi và sao lưu

### 15.1. Kiểm tra thường xuyên

1. Kiểm tra Core trước, SchoolOps sau; đối chiếu phiên bản runtime với source/image được bàn giao.
2. Xem worker heartbeat, command backlog, scan queue và notification dead-letter.
3. Kiểm lỗi pool/database, dung lượng và khả năng đăng nhập; xác nhận gói/routing/tổ còn hợp lệ.
4. Kiểm tra lịch backup và lần restore gần nhất theo quy trình của đơn vị.

| Hiện tượng | Hướng xử lý |
| --- | --- |
| Không đăng nhập/kết nối | Kiểm Identity Core, URL/issuer/client/network, trạng thái deployment |
| Hồ sơ chờ xác nhận | Kiểm worker, command/outbox, connector và Flowable; làm mới trước khi gửi lại |
| Không gửi được do tuyến thiếu người | Admin bổ sung điều phối viên hoạt động vào tổ phù hợp rồi thử lại |
| Không duyệt được dự toán | Kiểm người được giao, membership, xung đột, hạn mức và revision/hash |
| Tệp chờ/lỗi quét | Kiểm scanner/Core/worker; không bỏ qua trạng thái quét |
| HTTP 409 | Tải lại dữ liệu/preview/revision và đối chiếu trước khi gửi lại |
| HTTP 429 | Chờ thời gian trả về, giữ biểu mẫu; kiểm quota IP và nhịp polling |
| Không thấy hồ sơ/tệp | Kiểm quyền hiện hành, tổ, phân công, ACL và gói bật; không cấp admin như cách thay quyền nghiệp vụ |
| Email không tới | Kiểm SMTP bật, contact/opt-in, quyền case và trạng thái delivery; phân biệt Mailpit với thư thật |
| SMTP không rõ kết quả | Đối soát hộp thư, redrive có xác nhận rủi ro trùng theo mục 10 |

### 15.2. Backup/restore cặp deployment

Với kiến trúc hai repo phải dùng **backup cặp**, không dùng bản backup một stack cũ để suy ra đã đủ dữ liệu. Snapshot gồm hai commit, dependency khóa, database, kho tệp và cấu hình; công cụ tạm dừng writer nên cần cửa sổ bảo trì.

Ví dụ, thay tên project và đường dẫn bằng deployment đã xác nhận:

```powershell
$coreDirectory = 'D:/PMNM/sirocco-core'
$env:SIROCCO_BACKUP_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Passphrase backup ít nhất 16 ký tự' -AsSecureString)).Password
pnpm backup:pair:create --core-directory $coreDirectory --core-project sirocco-core-demo --app-project schoolops-connected-demo --output .local/backups/demo-pair.sirocco
Remove-Item Env:SIROCCO_BACKUP_PASSPHRASE
```

Passphrase giữ ngoài archive. Trước restore: xác thực backup, dừng đúng SchoolOps rồi Core nguồn để nhường cổng, giữ volume. Đích và project mới phải chưa có dữ liệu; nhập lại passphrase trong phiên:

```powershell
$env:SIROCCO_BACKUP_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Passphrase backup' -AsSecureString)).Password
pnpm backup:pair:restore --input .local/backups/demo-pair.sirocco --target D:/SchoolOps-Recovery/demo-pair --core-project sirocco-core-restored --app-project schoolops-restored
Remove-Item Env:SIROCCO_BACKUP_PASSPHRASE
```

Đọc báo cáo restore, fingerprint database và checksum tệp trước mở writer/chuyển sử dụng. Sau restore phải đăng nhập mới, tải bằng chứng, tiếp tục hồ sơ đang xử lý, thử lại cùng key, kiểm G03 ACL và đối soát báo cáo. Tạo được backup chưa chứng minh restore được.

Khi quay về nguồn, dừng đúng project restore và mở Core nguồn trước SchoolOps nguồn. Không xóa volume để nhường cổng. Hướng dẫn chuẩn: [CONNECTED-CORE.md — Backup và phục hồi](CONNECTED-CORE.md#backup-và-phục-hồi). [BACKUP-RESTORE.md](BACKUP-RESTORE.md) chủ yếu giữ quy trình stack tích hợp cũ.

## 16. Kiểm chứng và checklist nghiệm thu

### 16.1. Bộ kiểm tra kỹ thuật

Các lệnh sau được bàn giao để tái chạy, **không phải kết quả vừa chạy trong lần lập tài liệu này**:

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm siu:rooms:verify
pnpm source:verify
pnpm security:audit
pnpm legal:audit
```

Kiểm browser cần cài Chromium; integration cần đúng điều kiện của từng runner:

```powershell
pnpm exec playwright install chromium
node apps/web/test/admin-workspace.browser.mjs
pnpm test:rooms:browser
pnpm test:notifications:browser
pnpm test:integration:features
pnpm test:e2e
```

Chỉ chạy các bài tạo fixture, đo tải, gây lỗi, đổi gói/module và phục hồi trên deployment kiểm thử riêng theo runbook. Không chạy hàng loạt trên hệ thống đang có người dùng:

```powershell
pnpm demo:verify:connection
pnpm demo:verify:g01
pnpm demo:verify:v4
pnpm demo:verify:operations-ui
pnpm demo:verify:smtp-local
pnpm test:load:real
```

Gate retirement, phase4, bật/tắt module và recovery cặp có thêm tham số archive/hash hoặc môi trường; dùng đúng [CONNECTED-CORE.md](CONNECTED-CORE.md), [G02-RETIREMENT.md](G02-RETIREMENT.md), [RELEASE-PAIR.md](RELEASE-PAIR.md). Các kết quả phase cũ hoặc integrated-only không thay thế gate cặp mới.

### 16.2. Kịch bản ký nhận chức năng

Mọi ô dưới đây mặc định **chưa đánh dấu**; khi thực hiện ghi người kiểm, thời điểm, cặp SHA/image, gói và bằng chứng.

- [ ] Cài sạch/khởi động lại, đăng nhập đủ persona, xác nhận không gian và runtime.
- [ ] G01 tạo đúng phòng/nhóm thiết bị, chống gửi trùng, route đúng tổ và nhận điều phối.
- [ ] Trả bổ sung/gửi lại, chuyển người, giao cá nhân/tổ và nhận việc đúng quyền.
- [ ] G01 v4 chẩn đoán, chờ/tiếp tục, SLA và quyền cập nhật ảnh hưởng.
- [ ] Dự toán đúng revision/hash, chặn tự duyệt, hạn mức, vượt dự toán và đổi người duyệt.
- [ ] Upload/quét ảnh, chặn tệp chưa sạch, gửi nghiệm thu, trả làm lại cần ảnh vòng mới.
- [ ] Nghiệm thu độc lập, bàn giao/đóng; từ chối/trùng/rút/đóng chưa xử lý không tính là đã sửa.
- [ ] G03 phân loại/xử lý/nghiệm thu; kiểm ACL, ghi chú nội bộ, access log và chặn truy cập qua ID/tệp.
- [ ] Danh mục phòng, alias, import preview/commit, xung đột và bảo toàn lịch sử.
- [ ] Kiểm kê/bảo trì, ngày hợp lệ, revision, replay và quyền xem chi phí.
- [ ] QR đúng phòng sau đăng nhập, không tự gửi; thử thiết bị thật trên mạng nhận bàn giao.
- [ ] Inbox/đã đọc/thu hồi quyền; email có consent, đúng nội dung tối thiểu và đúng kênh.
- [ ] Delivery retry/dead-letter/redrive có quyền, lý do và xử lý uncertain-send.
- [ ] Báo cáo khớp danh sách nguồn cùng account/kỳ; cỡ mẫu nhỏ và dữ liệu thiếu thể hiện đúng.
- [ ] Admin cũ/mới hoạt động, non-admin bị chặn; tắt/bật gói giữ dữ liệu, G02 luôn 410.
- [ ] Tài khoản: chỉ nghiệm thu sau khi Core phù hợp; tạo, đổi mật khẩu, phân quyền/tổ, khóa và retry.
- [ ] Backup cặp, restore vào đích mới, checksum/fingerprint và tiếp tục hồ sơ/tệp sau phục hồi.
- [ ] Người dùng thật từng vai trò xác nhận; hoàn tất review và gate trên commit phát hành.

Mẫu ghi nhận mỗi ca: `Mã ca | Người kiểm/vai trò | Deployment/SHA/image | Pack | Bước thực hiện | Mong đợi | Thực tế | Đạt/lỗi/chưa kiểm | Bằng chứng/issue`.

### 16.3. Bằng chứng lịch sử và giới hạn diễn giải

[Biên bản triển khai 18/11/2026](DEPLOYMENT-OPERATIONS-2026-11-18.md) ghi có kiểm G01 v4 toàn chuỗi, QR/SSO, Mailpit, bảo trì và tải trên máy Docker 12 CPU/7785 MiB RAM. Nhịp polling 3 giây: 10/25/50 phiên hoàn tất, p95 request lần lượt 2736/3847/6437 ms. Nhịp 0,5 giây: mức 50 chỉ 32/50 xác nhận trong cửa sổ đo, có 20 phản hồi 429.

Đó là kết quả của lượt chạy lịch sử với phiên dùng chung tài khoản reference, không phải 50 tài khoản thật hoặc 50 upload đồng thời. Không chuyển thành cam kết tải production, không coi các gate này đã chạy trên SHA của tài liệu hiện tại.

## 17. Giới hạn và việc cần tiếp nhận tiếp

| Hạng mục | Tình trạng / việc còn lại |
| --- | --- |
| Quản lý tài khoản | Hoàn tất review/phát hành Core, pin cặp và kiểm tích hợp trước khi công nhận khả dụng |
| Chất lượng danh mục | Đối chiếu nguồn hiện hành và báo cáo audit; bổ sung tên/metadata đã xác nhận, không dùng số phòng thiếu tên trong tài liệu cũ như số hiện tại |
| Quản trị tòa/tầng | Màn chỉnh trực tiếp và quy trình xác minh hiện trạng chưa hoàn thiện theo tài liệu hướng phát triển |
| QR thực tế | Cấp URL/mạng/OIDC phù hợp, thử điện thoại vật lý tại trường |
| Email thật | Hiện có hỗ trợ SMTP; cấp relay và người nhận đã xác nhận, thử giao nhận ngoài Mailpit |
| Giám sát ngoài ứng dụng | Nối scraper có xác thực, cảnh báo, dung lượng object store và tình trạng backup |
| SLA/chi phí | Nhà trường duyệt lịch, ngày nghỉ, hạn mức, quy trình kinh phí và bàn giao |
| Tải và quota | Chốt số người/tải upload/SLO; kiểm nhiều người sau NAT và ảnh hưởng polling/quota IP |
| Pilot | Thu phản hồi người dùng thật theo vai trò, đo chọn sai phòng, bổ sung thông tin và dùng điện thoại |
| Production/DR | TLS, secret management, tài khoản riêng, retention, backup ngoài host, RPO/RTO và diễn tập |
| Chức năng ngoài phạm vi | G02 quan trắc, tích hợp EcoTrack, PWA/offline, HA/đa trường chưa được xác nhận trong bản bàn giao này |

G02 đã gỡ: bookmark cũ chỉ thông báo ngừng, API 410; dữ liệu lịch sử bảo toàn qua snapshot/archive theo [G02-RETIREMENT.md](G02-RETIREMENT.md). Không lấy các hướng dẫn G02 trong tài liệu phase cũ làm hướng dẫn vận hành hiện hành.

## 18. Danh sách vật phẩm bàn giao và ký nhận

- [ ] Source SchoolOps và source Core tương ứng, commit/tag, lockfile và tarball/checksum đúng manifest.
- [ ] Image digest hoặc quy trình build tái lập, Compose/overlay và tên project/network/cổng thực tế.
- [ ] Danh sách gói active cùng phiên bản hồ sơ cũ, routing/tổ, lịch/SLA và chính sách dự toán.
- [ ] Nguồn danh mục, mapping ID/alias, audit chất lượng và danh sách dữ liệu chưa xác minh.
- [ ] Tài khoản người vận hành và quyền theo vai trò; credential được chuyển qua kênh riêng.
- [ ] Cấu hình SMTP/consent/operator grant; xác định Mailpit hay relay thật.
- [ ] Backup mã hóa, checksum, nơi giữ passphrase riêng, báo cáo restore và lịch sao lưu.
- [ ] Kết quả kiểm thử đúng cặp SHA/image, checklist người dùng, lỗi mở và người chịu trách nhiệm.
- [ ] Hướng dẫn này cùng README, INSTALL, CONNECTED-CORE, USER-GUIDE, SECURITY và LICENSE/NOTICE.

| Xác nhận | Bên bàn giao | Bên tiếp nhận |
| --- | --- | --- |
| Họ tên / đơn vị | Điền khi ký | Điền khi ký |
| Ngày giờ / môi trường | Điền khi ký | Điền khi ký |
| Phạm vi đã kiểm và chấp nhận | Đính kèm checklist/bằng chứng | Đính kèm checklist/bằng chứng |
| Ngoại lệ và thời hạn xử lý | Ghi issue/người phụ trách | Xác nhận phạm vi tiếp nhận |

Không đánh dấu nghiệm thu phần chưa chạy hoặc chưa có phụ thuộc phù hợp. Các giới hạn, lỗi mở và điều kiện vận hành là một phần của nội dung bàn giao.
