# Bàn giao cho nhuy2k6 — cải tiến Reporter và email SchoolOps

Ngày cập nhật: **21/11/2026**  
Người thực hiện: **Tam**  
Repository: `SIU-Sirocco-2026/sirocco-schoolops`  
Nhánh bàn giao: `feat/tam-reporter-email-location`  
Nhánh nền: `feat/tam-schoolops-v4-hardening` tại commit `6dde086`  
Commit chức năng chính: `a29aa30`, `a25ef79`, `037886a`  
Commit tài liệu trước biên bản này: `f6b6766`

## 1. Mục đích của phần việc

Phần việc này xử lý hai yêu cầu do `nhuy2k6` trao đổi:

1. Hoàn thiện email thông báo cho người báo sự cố, chuẩn bị để sau này gắn SMTP thật của SIU Algo.
2. Rút gọn giao diện Reporter: người dùng chỉ cần xác định **Campus → Tầng → Phòng**, không phải chọn các trường kỹ thuật hoặc dữ liệu demo không cần thiết.

Mục tiêu triển khai là bổ sung chức năng trên nhánh riêng, không sửa nhánh của thành viên khác, không xóa dữ liệu lịch sử và không đưa bí mật SMTP vào Git.

## 2. Kết quả chức năng đã thực hiện

### 2.1. Luồng chọn vị trí mới của Reporter

Form tạo báo cáo G01 dành cho Reporter hiện có thứ tự:

1. Campus.
2. Tầng.
3. Phòng.
4. Tiêu đề sự cố.
5. Mô tả sự cố.

Quy tắc hoạt động:

- Chỉ hiện tầng thuộc campus đã chọn.
- Chỉ hiện phòng thuộc campus và tầng đã chọn.
- Khi đổi campus, hệ thống xóa tầng và phòng cũ.
- Khi đổi tầng, hệ thống xóa phòng cũ.
- Việc reset này ngăn gửi hồ sơ với `roomId` không còn phù hợp lựa chọn đang hiển thị.
- Nếu danh mục có dữ liệu nhập từ `room.txt`, Reporter chỉ thấy phòng nguồn thật; phòng demo/lịch sử không xuất hiện trong luồng tạo mới.
- Reporter không còn thấy ô tìm phòng, checkbox phòng demo/lịch sử, loại thiết bị và tài sản kiểm kê.
- Tiêu đề và mô tả vẫn được giữ vì đây là nội dung tối thiểu để bộ phận xử lý hiểu sự cố.

Thay đổi chỉ áp dụng cho form G01 có `activeAssetsOnly=true`. Luồng G03 và dữ liệu tài sản/hồ sơ lịch sử không bị xóa hay thay đổi schema.

### 2.2. Tương thích QR phòng

Luồng QR hiện hữu vẫn được giữ nguyên:

- QR chỉ chứa URL và ID phòng nội bộ, không chứa token.
- Người dùng vẫn phải đăng nhập và có quyền Reporter.
- Khi URL điền sẵn `roomId`, giao diện tự suy ra campus, tầng và phòng.
- QR không tự gửi hồ sơ; người dùng vẫn phải nhập nội dung và chủ động xác nhận gửi.

### 2.3. Email vòng đời cho người báo

Ngoài email giao việc cho kỹ thuật viên đã có, hệ thống bổ sung email cho Reporter ở ba mốc:

| Sự kiện nghiệp vụ | Loại notification | Người nhận |
| --- | --- | --- |
| Hệ thống tiếp nhận báo cáo | `g01.case.created` | Reporter tạo hồ sơ |
| Coordinator trả hồ sơ để bổ sung | `g01.supplement.requested` | Reporter của hồ sơ |
| Hồ sơ được phê duyệt và đóng | `g01.case.closed` | Reporter của hồ sơ |

Email không được gửi trực tiếp trong HTTP request. Sự kiện được ghi vào notification outbox và worker xử lý theo cơ chế delivery hiện hữu.

### 2.4. Nội dung email an toàn

Mỗi email chỉ chứa:

- loại cập nhật;
- mã hồ sơ;
- thời gian sự kiện theo `Asia/Ho_Chi_Minh`;
- hướng dẫn hành động tiếp theo;
- liên kết đăng nhập vào SchoolOps.

Email không chứa:

- tiêu đề sự cố;
- mô tả sự cố;
- bằng chứng/tệp đính kèm;
- thông tin phân quyền nội bộ;
- access token hoặc credential.

Ba subject Reporter hiện dùng:

- `[SIU SchoolOps] Đã tiếp nhận hồ sơ <mã hồ sơ>`;
- `[SIU SchoolOps] Hồ sơ <mã hồ sơ> cần bổ sung`;
- `[SIU SchoolOps] Hồ sơ <mã hồ sơ> đã đóng`.

### 2.5. Kiểm tra quyền trước lúc gửi

Worker không tin hoàn toàn dữ liệu đã xếp hàng từ trước. Trước khi gửi email Reporter, hệ thống kiểm tra lại:

- membership vẫn đang được bật;
- người nhận vẫn có vai trò `reporter`;
- người nhận đúng là `reporter_id` của hồ sơ;
- người nhận còn quyền đọc hồ sơ theo chính sách hiện hành;
- địa chỉ email đã được cấu hình;
- người nhận vẫn đang `opted_in`.

Nếu quyền hoặc opt-in bị thu hồi trước lúc gửi, delivery không được phép gửi như một email hợp lệ.

Email kỹ thuật viên vẫn kiểm tra vai trò Technician, phân công hiện hành và ACL như trước.

### 2.6. Độ bền và tránh gửi lặp thiếu kiểm soát

Phần mới tái sử dụng cơ chế notification hiện hữu:

- delivery bền vững trong database;
- unique constraint/idempotency theo sự kiện và người nhận;
- retry có giới hạn đối với lỗi chắc chắn chưa gửi;
- dead-letter khi kết quả SMTP không chắc chắn;
- Message-ID ổn định để operator đối soát;
- timeout tuyệt đối cho mỗi lần SMTP;
- không tự động gửi lại trường hợp có nguy cơ thư đã được SMTP chấp nhận.

### 2.7. Màn hình quản trị email

API và giao diện vận hành hiện liệt kê cả:

- Reporter đang hoạt động;
- Technician đang hoạt động.

Admin có thể lưu email đã xác nhận và trạng thái đồng ý nhận thư. Danh sách hiển thị vai trò để phân biệt người báo với kỹ thuật viên. Cơ chế optimistic revision và audit hiện hữu vẫn được giữ.

## 3. Các tệp chính đã thay đổi

### Backend

- `apps/api/src/notifications.ts`: tạo delivery email vòng đời cho Reporter.
- `apps/api/src/outbox.ts`: nối sự kiện G01 với notification outbox sau khi ghi event.
- `apps/api/src/email-notifications.ts`: template, nội dung an toàn, truy vấn sự kiện và kiểm quyền khi gửi.
- `apps/api/src/smtp.ts`: SMTP sender nhận `subject` và `text` theo từng loại notification.
- `apps/api/src/operations.ts`: cho phép quản trị email của Reporter và Technician.

### Frontend

- `apps/web/src/CaseWorkspace.tsx`: cascade Campus → Tầng → Phòng và ẩn trường dư trong form Reporter.
- `apps/web/src/Operations.tsx`: quản trị người nhận email theo vai trò.

### Kiểm thử và tài liệu

- `apps/api/test/smtp.test.ts`: kiểm tra template và ngăn lộ dữ liệu nhạy cảm.
- `apps/api/test/operations.integration.test.ts`: kịch bản ba email vòng đời Reporter qua PostgreSQL/Mailpit.
- `apps/web/test/room-fields.browser.mjs`: kiểm thử trình duyệt thật cho cascade, reset, QR và mobile.
- `apps/web/test/fixtures/room-fields.tsx`: fixture mô phỏng QR điền sẵn phòng.
- `docs/openapi.yaml`: cập nhật API email contacts.
- `docs/OPERATIONS-V4-QR-SMTP.md`: cập nhật runbook email vòng đời.
- `BAO-CAO-CAI-TIEN-REPORTER-EMAIL-2026-11-20.md`: báo cáo kỹ thuật và tiêu chí trước merge.

## 4. Bằng chứng kiểm thử đã chạy

### Đã đạt

| Nhóm kiểm tra | Kết quả |
| --- | --- |
| TypeScript API | Đạt |
| TypeScript Web | Đạt |
| API unit suite | 62 đạt, 0 lỗi, 9 bài integration skip đúng điều kiện môi trường |
| Web unit suite | 21/21 đạt |
| Script unit suite của repository | 58/58 đạt |
| Browser Reporter | Đạt |
| Production build API | Đạt |
| Production build Web | Đạt; Vite chỉ cảnh báo chunk lớn hiện hữu |
| `git diff --check` | Đạt |

Browser Reporter đã tự động kiểm tra:

- tầng và phòng bị khóa khi chưa chọn cấp cha;
- chọn Lewis Campus → tầng 2 → phòng `LEW201` tạo đúng payload;
- không có searchbox và loại thiết bị trong form Reporter;
- phòng `LEGACY101` không xuất hiện;
- đổi campus xóa phòng cũ;
- mô phỏng QR `LEW201` tự điền lại Lewis Campus, tầng 2 và phòng;
- fieldset không tràn ngang ở viewport rộng 360 px;
- không phát sinh lỗi JavaScript trên trang.

### Cập nhật nghiệm thu Docker ngày 24/11/2026

Docker Desktop đã được khởi động đúng từ bản cài theo tài khoản Windows và `pnpm test:operations` đã đạt trên PostgreSQL/Mailpit thật. Lần chạy đầu phát hiện constraint database cũ chưa cho phép ba `event_type` Reporter; migration 29 đã mở rộng constraint mà không sửa dữ liệu cũ. Lần chạy lại đạt hoàn toàn.

Các kịch bản sau đã đạt trong container cô lập:

- PostgreSQL transaction thật cho notification lifecycle;
- sáu thư trong Mailpit của kịch bản tích hợp;
- opt-out/thu hồi quyền trong integration test;
- SMTP timeout, uncertain delivery và redrive trên Mailpit.

Migration được kiểm tra lặp an toàn và xác nhận đủ bốn loại sự kiện email. Công cụ `pnpm smtp:preflight` cũng đã đạt với Mailpit tạm thời và xác nhận không gửi thư. SMTP Algo thật vẫn chưa thể thử vì chưa được cấp host/credential chính thức.

## 5. Cấu hình SMTP thật còn cần nhuy2k6/SIU cung cấp

Không có credential SMTP nào được commit. Để gửi email thật, cần thống nhất và cấp qua kênh bí mật:

- `SMTP_HOST`;
- `SMTP_PORT`;
- dùng STARTTLS hay TLS trực tiếp;
- `SMTP_FROM` và tên hiển thị;
- `SMTP_USER`;
- `SMTP_PASSWORD` hoặc app password;
- `APP_PUBLIC_ORIGIN` là URL SchoolOps người dùng truy cập được;
- một hoặc vài địa chỉ thử đã đồng ý nhận thư.

Không gửi password trong issue, PR, commit hoặc nhóm chat công khai. Secret phải nằm trong secret store hoặc biến môi trường của deployment.

## 6. Những điểm cần nhuy2k6 xác nhận về nghiệp vụ

1. Ba mốc email Reporter đã đúng chưa: tiếp nhận, cần bổ sung, đóng hồ sơ?
2. Có giữ trường **Tiêu đề sự cố** không? Hiện tại giữ để người xử lý có thông tin tối thiểu.
3. Tên campus/tầng/phòng trong `room.txt` đã phù hợp cách gọi thực tế tại SIU chưa?
4. Địa chỉ gửi chính thức và tên hiển thị nên là gì?
5. Có cần thêm mốc email khác không, ví dụ đã phân công hoặc đang xử lý? Nếu thêm cần tránh gửi quá nhiều thư.
6. Ai là người xác nhận consent và email của Reporter trong giai đoạn demo/nghiệm thu?

## 7. Checklist nghiệm thu trước merge

- [ ] `nhuy2k6` review diff nghiệp vụ và giao diện.
- [ ] Xác nhận giữ hoặc bỏ trường Tiêu đề.
- [x] Bật Docker daemon.
- [x] Chạy `pnpm test:operations` và đạt trên PostgreSQL/Mailpit cô lập.
- [ ] Mở Mailpit, kiểm tra đủ thư và nội dung không lộ dữ liệu hồ sơ.
- [ ] Chạy lại CI/release gates trên commit cuối của PR.
- [ ] Kiểm tra form Reporter trên điện thoại hoặc viewport thật.
- [ ] Thử một vòng đủ Reporter → Coordinator → Technician → Approver.
- [ ] Chỉ cấu hình SMTP SIU sau khi Mailpit đạt.
- [ ] Merge bằng Pull Request vào đúng nhánh tích hợp mà `nhuy2k6` chỉ định; không push thẳng vào nhánh của bạn ấy.

## 8. Cách chạy kiểm tra nhanh

```powershell
git fetch origin
git switch feat/tam-reporter-email-location
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm test:rooms:browser
pnpm test:operations
```

`pnpm test:operations` yêu cầu Docker daemon hoạt động và tự dựng PostgreSQL/Mailpit riêng; không dùng database SIU đang vận hành.

## 9. Phạm vi được giữ nguyên

- Không force-push hoặc ghi đè nhánh của `nhuy2k6`.
- Không xóa/sửa hồ sơ lịch sử.
- Không đổi schema phòng/tài sản chỉ để phục vụ giao diện.
- Không làm yếu ACL hoặc cho admin tự động đọc mọi hồ sơ.
- Không bật relay email Internet mặc định.
- Không commit secret, token, email thử hoặc nội dung Mailpit.

## 10. Đề xuất cách merge

Tạo PR từ:

`feat/tam-reporter-email-location`

sang nhánh tích hợp mới nhất do `nhuy2k6` chỉ định. Không nên chọn `main` theo phỏng đoán. Sau khi rebase/merge với nhánh đích, chạy lại toàn bộ test vì code workflow hoặc UI của `nhuy2k6` có thể đã thay đổi.

Kết luận: phần chức năng, migration và kiểm thử PostgreSQL/Mailpit đã hoàn thành. Điều kiện còn thiếu cho email Internet là xác nhận nghiệp vụ với `nhuy2k6`, nhận cấu hình SMTP chính thức qua kênh an toàn, chạy `pnpm smtp:preflight`, rồi gửi thử có kiểm soát đến người nhận đã đồng ý.
