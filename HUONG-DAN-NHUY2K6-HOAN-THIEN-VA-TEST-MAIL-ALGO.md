# Hướng dẫn cho nhuy2k6 hoàn thiện và kiểm thử mail Algo

Cập nhật: **24/11/2026**  
Nhánh nguồn: `feat/tam-algo-smtp-readiness`  
Phạm vi: SMTP/mail Algo; không chỉnh UI và không tích hợp Core mới trong tài liệu này.

## 1. Trạng thái đã bàn giao

Phần code hiện đã có:

- email giao việc cho Technician;
- email cho Reporter khi tiếp nhận hồ sơ;
- email cho Reporter khi cần bổ sung;
- email cho Reporter khi hồ sơ đóng;
- kiểm tra membership, vai trò, quan hệ hồ sơ, ACL và opt-in trước khi gửi;
- outbox, retry có giới hạn, dead-letter và Message-ID ổn định;
- migration 29 cho bốn loại sự kiện email;
- SMTP preflight không gửi thư;
- integration test PostgreSQL + Mailpit.

Các bài local đã đạt ngày 24/11/2026:

- `pnpm test:operations`;
- `pnpm test:notifications:integration` — 19/19;
- API unit — 62 đạt, 0 lỗi, 9 bài phụ thuộc môi trường skip;
- Web unit — 21/21;
- script unit — 58/58;
- `pnpm typecheck`;
- `pnpm build`.

Phần nhuy2k6 còn thực hiện là lấy cấu hình mail Algo chính thức, chạy preflight, gửi thử có kiểm soát và xác nhận khả năng nhận thư thực tế.

## 2. Không làm các việc sau

- Không dùng mật khẩu Gmail/Outlook cá nhân.
- Không ghi password/app password vào source, Markdown, issue hoặc PR.
- Không sửa `.env.example` thành credential thật.
- Không commit `.env` hoặc thư mục `.local/`.
- Không bật gửi hàng loạt ngay lần đầu.
- Không thử bằng địa chỉ người dùng chưa đồng ý nhận thư.
- Không chạy redrive delivery `SMTP_DELIVERY_UNCERTAIN` trước khi kiểm tra hộp thư.
- Không merge thẳng vào nhánh UI hoặc Core của thành viên khác.

## 3. Lấy đúng nhánh và kiểm tra source

Trong PowerShell:

```powershell
git fetch origin
git switch feat/tam-algo-smtp-readiness
git pull --ff-only origin feat/tam-algo-smtp-readiness
git status --short
git log -3 --oneline
```

Kết quả mong đợi:

- `git status --short` không in gì;
- lịch sử có các commit về migration, SMTP preflight và tài liệu nghiệm thu;
- không có file credential chưa track.

Nếu cần đưa phần này vào nhánh tích hợp mới hơn, tạo PR hoặc nhánh tích hợp riêng. Không copy từng file bằng tay và không force-push nhánh người khác.

## 4. Thông tin phải xin từ quản trị mail Algo

Không đoán các giá trị. Cần được cung cấp qua kênh kín:

| Thông tin | Ví dụ định dạng, không phải giá trị thật |
| --- | --- |
| Nhà cung cấp | Google Workspace, Microsoft 365 hoặc SMTP SIU |
| SMTP host | `smtp.example.edu` |
| SMTP port | `587` hoặc `465` theo tài liệu nhà cung cấp |
| Chế độ bảo mật | STARTTLS hoặc TLS trực tiếp |
| Địa chỉ From | `schoolops@example.edu` |
| SMTP username | Tài khoản/relay do quản trị cấp |
| SMTP credential | App password/token/credential riêng |
| URL SchoolOps | URL HTTPS người nhận truy cập được |
| Người nhận thử | Một địa chỉ đã xác nhận và đồng ý |

Cũng cần hỏi:

1. SMTP AUTH có được bật cho tài khoản không?
2. From có bắt buộc trùng username không?
3. Có SMTP relay theo IP hay phải đăng nhập không?
4. Giới hạn gửi theo phút/ngày là bao nhiêu?
5. SPF, DKIM và DMARC của tên miền đã cấu hình chưa?

## 5. Chạy lại kiểm thử Mailpit trước khi dùng mail thật

### 5.1. Bật Docker Desktop

Mở Docker Desktop và chờ engine sẵn sàng. Kiểm tra:

```powershell
docker version
docker info
```

Phải thấy thông tin cả Client và Server. Nếu chỉ có Client hoặc báo không tìm thấy `dockerDesktopLinuxEngine`, Docker daemon chưa sẵn sàng.

### 5.2. Cài dependency và chạy test

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test:notifications:integration
pnpm test:operations
```

`test:operations` tự tạo PostgreSQL và Mailpit cô lập, không dùng database SchoolOps đang vận hành. Test tự dọn container sau khi chạy.

Kết quả bắt buộc:

```text
# pass 1
# fail 0
PASS: in-app/email isolation, real local SMTP, concurrency, opt-out/revocation, uncertain-send recovery/redrive...
```

Nếu gặp lỗi constraint `notification_deliveries_event_type_check`, source chưa có migration 29 hoặc database chưa chạy migration mới. Không sửa trực tiếp constraint trên database thật để “chữa cháy”. Kiểm tra đúng nhánh/commit và khởi động ứng dụng theo quy trình migration.

## 6. Tạo file secret local đúng cách

Tạo file:

```text
.local/smtp-algo.env
```

`.local/` đã nằm trong `.gitignore`. Điền giá trị thật tại máy được phép kiểm thử:

```dotenv
SMTP_ENABLED=true
SMTP_HOST=gia-tri-do-quan-tri-cap
SMTP_PORT=587
SMTP_SECURE=false
SMTP_ALLOW_INSECURE_LOCAL=false
SMTP_FROM=dia-chi-gui-duoc-cap
SMTP_USER=tai-khoan-duoc-cap
SMTP_PASSWORD=credential-duoc-cap
APP_PUBLIC_ORIGIN=https://dia-chi-schoolops-thuc-te
```

Quy ước:

- Port `587` thường dùng STARTTLS: `SMTP_SECURE=false`.
- Port `465` thường dùng TLS trực tiếp: `SMTP_SECURE=true`.
- Phải theo tài liệu của nhà cung cấp, không suy đoán chỉ dựa vào port.
- `SMTP_ALLOW_INSECURE_LOCAL` luôn là `false` với mail thật.
- `APP_PUBLIC_ORIGIN` chỉ chứa origin HTTPS, không có path, query, username hoặc password.
- `SMTP_USER` và `SMTP_PASSWORD` phải cùng có hoặc cùng không có trong trường hợp relay không yêu cầu auth.

Kiểm tra Git không nhìn thấy file:

```powershell
git check-ignore -v .local/smtp-algo.env
git status --short
```

Lệnh đầu phải chỉ ra quy tắc `.local/` trong `.gitignore`; lệnh sau không được liệt kê file secret.

## 7. Nạp secret vào PowerShell mà không in giá trị

Chạy trong terminal cục bộ, không chia sẻ màn hình và không bật transcript:

```powershell
Get-Content .local/smtp-algo.env | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith('#')) {
    $name, $value = $line -split '=', 2
    [Environment]::SetEnvironmentVariable($name.Trim(), $value, 'Process')
  }
}
```

Không chạy `Get-ChildItem Env:` và không `echo $env:SMTP_PASSWORD`.

Khi đóng cửa sổ PowerShell, các biến cấp `Process` sẽ mất. File secret vẫn phải được bảo vệ theo quy định của nhóm và xóa an toàn khi không còn cần.

## 8. Chạy SMTP preflight

Sau khi nạp biến:

```powershell
pnpm smtp:preflight
```

Preflight thực hiện:

- kiểm tra kiểu và tính đầy đủ của cấu hình;
- kết nối SMTP;
- yêu cầu STARTTLS nếu không dùng TLS trực tiếp;
- xác minh đăng nhập nếu có credential;
- không gọi `sendMail()`;
- không in username/password.

Ví dụ kết quả đạt:

```json
{
  "passed": true,
  "host": "smtp.example.edu",
  "port": 587,
  "tls": "starttls-required",
  "from": "schoolops@example.edu",
  "publicOrigin": "https://schoolops.example.edu",
  "authenticationConfigured": true,
  "messageSent": false
}
```

Không chụp màn hình kết quả nếu hostname/From bị xem là thông tin nội bộ.

### Cách xử lý khi preflight lỗi

| Hiện tượng | Kiểm tra |
| --- | --- |
| Kết nối timeout/refused | Host, port, firewall, VPN và allowlist IP |
| TLS/certificate lỗi | Chế độ 465/587, CA, proxy chặn TLS; không tắt TLS để vượt lỗi |
| Authentication failed | SMTP AUTH, username, app password/token và chính sách tenant |
| Invalid From | From phải là địa chỉ email hợp lệ và có thể phải trùng tài khoản |
| Invalid origin | URL phải là `https://host`, không có path/query/credential |

Preflight cố ý không in lỗi chi tiết để tránh log rò rỉ thông tin. Nếu cần chẩn đoán sâu, thực hiện trên máy quản trị và chỉ chia sẻ mã lỗi đã được che secret.

## 9. Không dùng Mailpit overlay khi thử mail thật

`compose.smtp-local.yaml` và cấu hình SIU local hiện hướng SMTP đến Mailpit. Không dùng overlay này cho lượt thử mail Algo.

Khi triển khai thử:

1. Giữ nguyên các overlay Core/database cần thiết của môi trường.
2. Bỏ riêng overlay Mailpit khỏi API/worker.
3. Nạp các biến SMTP từ secret store hoặc file env local được bỏ qua Git.
4. Đảm bảo API có `SMTP_ENABLED=true` để màn vận hành báo đúng trạng thái.
5. Đảm bảo worker nhận đầy đủ biến SMTP và `APP_PUBLIC_ORIGIN`.
6. Khởi động lại API/worker; không xóa volume.

Không chạy `docker compose down -v`, vì tùy chọn `-v` có thể xóa volume dữ liệu. Nếu cấu hình deployment hiện tại do script `pnpm siu:up` sinh overlay Mailpit, không tự sửa file sinh ra trên nhánh chung; tạo cấu hình môi trường riêng hoặc nhờ người quản trị triển khai thay overlay.

## 10. Cấu hình người nhận thử trong SchoolOps

Đăng nhập bằng admin có quyền vận hành:

1. Mở **Giám sát vận hành**.
2. Chọn Reporter thử.
3. Nhập email đã xác nhận.
4. Chỉ bật opt-in sau khi người nhận đồng ý.
5. Lưu và ghi lại revision/kết quả, không ghi credential.
6. Lặp lại cho Technician thử nếu cần kiểm email giao việc.

Không mượn consent của tài khoản khác và không thay email thật đang hoạt động chỉ để test.

## 11. Kịch bản gửi thử end-to-end

Dùng hồ sơ có tiêu đề bắt đầu bằng `[KIỂM THỬ SMTP ALGO]` và mô tả rõ đây không phải sự cố thật.

### Bước 1 — Reporter tạo hồ sơ

Kỳ vọng Reporter nhận email **Đã tiếp nhận hồ sơ**.

Kiểm tra:

- From và tên hiển thị đúng;
- mã hồ sơ đúng;
- thời gian theo Việt Nam;
- link dùng `APP_PUBLIC_ORIGIN` đúng;
- email không chứa tiêu đề/mô tả/bằng chứng/token.

### Bước 2 — Coordinator trả bổ sung

Kỳ vọng Reporter nhận email **Hồ sơ cần bổ sung**. Đăng nhập từ link và xác nhận đúng hồ sơ, đúng quyền.

### Bước 3 — Coordinator phân công

Kỳ vọng Technician đã opt-in nhận email giao việc. Người không được phân công không nhận email.

### Bước 4 — Technician xử lý và Approver đóng

Kỳ vọng Reporter nhận email **Hồ sơ đã đóng**.

### Bước 5 — Kiểm tra thu hồi

Tắt opt-in của tài khoản thử, tạo sự kiện mới phù hợp và xác nhận hệ thống không gửi thêm thư cho người đã opt-out.

Sau test, giữ hồ sơ theo chính sách audit của hệ thống; không xóa lịch sử để che dữ liệu kiểm thử.

## 12. Checklist nội dung và khả năng chuyển thư

- [ ] Không có tiêu đề/mô tả/bằng chứng hồ sơ trong email.
- [ ] Không có token hoặc URL chứa credential.
- [ ] From đúng địa chỉ được quản trị cho phép.
- [ ] Reply-To/hành vi trả lời phù hợp chính sách.
- [ ] Link mở được từ mạng của người nhận.
- [ ] Thư đến Inbox hoặc xác định rõ lý do vào Spam.
- [ ] SPF pass.
- [ ] DKIM pass nếu nhà cung cấp hỗ trợ/cấu hình.
- [ ] DMARC không reject/quarantine ngoài dự kiến.
- [ ] Không có email trùng cho cùng event/recipient/channel.
- [ ] Opt-out và thu hồi quyền có hiệu lực trước lúc gửi.

Có thể xem SPF/DKIM/DMARC trong phần “Show original/Xem bản gốc” của hộp thư nhận. Chỉ lưu bằng chứng đã che địa chỉ, Message-ID nội bộ và nội dung nhạy cảm.

## 13. Theo dõi delivery và xử lý lỗi

Trong màn vận hành, theo dõi các trạng thái email:

- `pending`: đang chờ worker;
- `processing`: worker đã claim;
- `retry_wait`: lỗi tạm thời, chờ retry;
- `delivered`: SMTP đã chấp nhận;
- `dead_letter`: cần operator đối soát.

Lưu ý: `delivered` nghĩa là SMTP đã chấp nhận, không bảo đảm thư đã vào Inbox.

Với `SMTP_DELIVERY_UNCERTAIN`:

1. Kiểm tra hộp thư nhận và log nhà cung cấp trước.
2. Đối chiếu Message-ID.
3. Chỉ redrive khi operator chấp nhận rủi ro thư trùng.
4. Ghi reason rõ ràng và dùng idempotency key mới theo API.

## 14. Rollback an toàn

Nếu mail thật có lỗi:

1. Đặt `SMTP_ENABLED=false` cho API và worker.
2. Khởi động lại hai service.
3. Không xóa delivery/database/volume.
4. Giữ dead-letter để đối soát.
5. Không redrive hàng loạt.
6. Quay lại Mailpit nếu cần tiếp tục kiểm thử local.

Sau rollback, nghiệp vụ tạo/xử lý hồ sơ vẫn phải hoạt động; chỉ kênh email bị tắt.

## 15. Bằng chứng cần gửi lại nhóm

Không gửi secret. Chỉ bàn giao:

- commit/source đã test;
- thời gian test;
- nhà cung cấp và chế độ TLS, nếu được phép công bố nội bộ;
- kết quả `pnpm smtp:preflight` đã che thông tin nội bộ;
- kết quả `pnpm test:operations`;
- mã hồ sơ thử;
- bốn mốc email đã nhận;
- kết quả SPF/DKIM/DMARC;
- Inbox hay Spam;
- lỗi/giới hạn gửi;
- xác nhận đã opt-out tài khoản thử nếu không tiếp tục sử dụng.

## 16. Tiêu chí hoàn tất

Chỉ đánh dấu phần mail Algo hoàn tất khi:

1. `pnpm test:operations` đạt trên commit định merge.
2. `pnpm smtp:preflight` đạt với cấu hình thật.
3. Người nhận thử nhận đúng các email nghiệp vụ.
4. Không lộ dữ liệu hồ sơ hoặc credential.
5. Opt-out/thu hồi quyền được xác minh.
6. Có phương án rollback đã thử hoặc được review.
7. PR được review và merge vào đúng nhánh tích hợp do nhóm chỉ định.

Nếu chưa có credential mail Algo, dừng ở bước Mailpit và preflight cấu hình local; không thể tuyên bố đã gửi mail thật.
