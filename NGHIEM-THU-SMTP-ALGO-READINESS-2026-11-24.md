# Nghiệm thu mức sẵn sàng SMTP Algo — 24/11/2026

Nhánh độc lập: `feat/tam-algo-smtp-readiness`  
Phạm vi: backend email, migration, kiểm thử và runbook; **không sửa UI hoặc Core**.

## Kết quả

- Docker Desktop 29.9.3 đã khởi động và kết nối thành công.
- `pnpm test:operations` đạt trên PostgreSQL và Mailpit thật, cô lập với dữ liệu SIU.
- `pnpm test:notifications:integration` đạt 19/19.
- API unit đạt 62 bài, 9 bài phụ thuộc môi trường được skip theo thiết kế, không có lỗi.
- API TypeScript đạt.
- SMTP preflight đạt với Mailpit tạm thời; không gửi message.

## Lỗi được phát hiện và sửa

Lần chạy integration đầu tiên thất bại vì constraint `notification_deliveries_event_type_check` của migration 26 chỉ chấp nhận `g01.assignment.created`. Ba sự kiện Reporter mới bị PostgreSQL từ chối.

Migration 29 thực hiện:

1. Giữ nguyên bảng và toàn bộ delivery hiện hữu.
2. Thay constraint bằng danh sách bốn sự kiện được hỗ trợ:
   - `g01.assignment.created`;
   - `g01.case.created`;
   - `g01.supplement.requested`;
   - `g01.case.closed`.
3. Ghi version 29 trong cùng transaction migration.
4. Chạy lặp an toàn dựa trên `schema_migrations`.

Integration test kiểm tra version 26/29 và định nghĩa constraint có đủ bốn sự kiện. Sau sửa, toàn bộ bài vận hành/Mailpit đạt.

## Preflight mail thật

Lệnh mới:

```powershell
pnpm smtp:preflight
```

Lệnh đọc cấu hình qua biến môi trường, kiểm tra host/port/TLS/đăng nhập SMTP bằng `verify()`, không gọi `sendMail()`. Kết quả không in username hoặc password và ghi rõ `messageSent: false`.

Preflight chỉ là kiểm tra kết nối/xác thực. Sau khi đạt vẫn phải gửi thử có kiểm soát đến một địa chỉ đã xác nhận để kiểm tra From, inbox/spam, SPF/DKIM/DMARC và liên kết SchoolOps.

## Phần chưa thể tự động hoàn thành

Chưa có thông tin chính thức của mail Algo:

- nhà cung cấp;
- SMTP host/port;
- STARTTLS hay TLS trực tiếp;
- địa chỉ From;
- username/password hoặc cơ chế relay;
- URL SchoolOps công khai;
- địa chỉ nhận thử đã đồng ý.

Không đoán các giá trị này và không commit secret. Khi nhóm cung cấp qua kênh kín, nạp chúng vào secret store/biến môi trường rồi chạy preflight. Nếu đạt, mới bật worker trên môi trường thử và gửi một chuỗi nghiệp vụ Reporter → Coordinator → Technician → Approver.

## Lệnh nghiệm thu lại

```powershell
pnpm --filter @sirocco/api exec tsc --noEmit
pnpm --filter @sirocco/api test
pnpm test:notifications:integration
pnpm test:operations
pnpm smtp:preflight
```

Lệnh cuối cần biến SMTP. Không đặt secret trong command được ghi lịch sử hoặc CI log dùng chung.
