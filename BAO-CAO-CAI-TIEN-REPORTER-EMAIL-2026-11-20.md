# Báo cáo cải tiến Reporter và email SchoolOps

Ngày thực hiện: 20/11/2026  
Nhánh độc lập: `feat/tam-reporter-email-location`  
Nhánh nền: `feat/tam-schoolops-v4-hardening`

## Kết quả nghiệp vụ

### 1. Form báo sự cố đúng nhu cầu người báo

Luồng G01 dành cho Reporter được rút gọn thành **Campus → Tầng → Phòng → Tiêu đề → Mô tả**. Danh sách sau phụ thuộc danh sách trước; đổi campus hoặc tầng sẽ xóa phòng cũ để không gửi nhầm vị trí. Form không còn hiển thị tìm kiếm phòng, phòng demo/lịch sử, loại thiết bị hoặc tài sản kiểm kê cho Reporter.

QR phòng vẫn hoạt động: khi URL đã điền `roomId`, giao diện tự suy ra campus và tầng tương ứng nhưng không tự gửi hồ sơ. Luồng G03 và dữ liệu hồ sơ/tài sản lịch sử không bị xóa hoặc đổi cấu trúc.

### 2. Email cho người báo sự cố

Người báo đã xác nhận địa chỉ và đồng ý nhận thư nhận thông báo ở ba mốc:

- hệ thống tiếp nhận báo cáo;
- hồ sơ bị trả về để bổ sung;
- hồ sơ được phê duyệt và đóng.

Kỹ thuật viên tiếp tục nhận email giao việc như trước. Mọi thư đi qua outbox/worker bền vững, có retry/dead-letter và Message-ID ổn định; request nghiệp vụ không gọi SMTP trực tiếp.

Nội dung thư chỉ gồm loại cập nhật, mã hồ sơ, thời gian theo múi giờ Việt Nam và liên kết đăng nhập. Tiêu đề sự cố, mô tả, bằng chứng và token không được đưa vào email. Trước lúc gửi, worker kiểm lại membership đang bật, vai trò, quan hệ với hồ sơ, quyền đọc hiện hành và trạng thái opt-in.

### 3. Quản trị người nhận

Màn hình vận hành cho phép admin cấu hình địa chỉ/opt-in cho cả Reporter và Technician, đồng thời hiển thị vai trò để tránh chọn nhầm. API dùng optimistic revision và audit như cơ chế hiện hữu.

## Cấu hình SMTP thật

Không có mật khẩu SIU nào được ghi vào Git. Khi có tài khoản SMTP chính thức, operator cấu hình bí mật ở môi trường triển khai bằng các biến trong `.env.example`: `SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD`, `APP_PUBLIC_ORIGIN`. Phải bỏ override Mailpit trước khi bật relay thật và thử trước với một danh sách người nhận đã xác nhận.

## Kiểm thử tự động

- API unit: 71 bài, 62 đạt và 9 bài tích hợp được bỏ qua đúng điều kiện môi trường.
- Web unit: 21/21 đạt.
- Browser Reporter: đạt các tình huống cascade, chỉ dùng danh mục phòng nguồn, reset phụ thuộc, QR điền sẵn và viewport 360 px.
- TypeScript API và Web: đạt.
- `git diff --check`: đạt.

Bài `pnpm test:operations` cần Docker daemon để tự dựng PostgreSQL và Mailpit. Tại thời điểm kiểm thử, Docker CLI có mặt nhưng Docker Desktop/daemon không tồn tại hoặc không chạy trên máy, vì vậy chưa được phép ghi nhận bài tích hợp SMTP là đạt. Cần chạy lại bài này trước khi merge.

## Phạm vi không thay đổi

- Không force-push, không sửa hoặc xóa nhánh của thành viên khác.
- Không đổi schema dữ liệu vị trí/tài sản và không xóa hồ sơ lịch sử.
- Không tự bật SMTP Internet và không commit credential.
- Chưa gửi email thật tới miền SIU vì chưa có máy chủ/tài khoản được cấp.

## Tiêu chí trước khi merge

1. Docker hoạt động và `pnpm test:operations` đạt, kiểm tra đủ sáu thư trong Mailpit (ba giao việc hiện hữu và ba mốc Reporter trong kịch bản tích hợp).
2. Review nội dung email với người phụ trách SIU Algo và xác nhận địa chỉ `SMTP_FROM`.
3. Chạy toàn bộ release gates của repository trên CI.
4. Merge bằng Pull Request; không nhập thẳng vào nhánh tính năng của `nhuy2k6`.
