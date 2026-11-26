<!-- SPDX-License-Identifier: Apache-2.0 -->
# Triển khai vận hành SIU — 18/11/2026

Nhánh `feat/van-hanh-v4-qr-giam-sat` dựa trên bản tích hợp phòng `24d79fa`. Không cập nhật `main`. Phạm vi là các mục 2–5 của bảng phát triển; giữ nguyên 13 phòng thiếu tên và danh mục phòng hiện hành. Màn quản trị tòa/tầng và đối chiếu phòng thực trong mục 1 vẫn là công việc riêng.

## Môi trường và dữ liệu

- Ứng dụng: http://localhost:3001; Mailpit: http://localhost:18025.
- Cặp deployment: `schoolops-siu` / `sirocco-siu`; schema SchoolOps **28**. Không thay source hoặc quota Core.
- G01 **4.0.0** đã validate/install/activate, chỉ áp dụng hồ sơ mới; G03 giữ **3.0.0**. Không đổi gói đã ghim trên hồ sơ cũ.
- Có snapshot mã hóa app/Core database, object volume và cấu hình trước triển khai; rollback image tags giữ ở máy local. Không đưa backup, khóa, tài khoản hoặc token lên Git.
- Đối chiếu fingerprint dữ liệu trước triển khai: **55 cases, 590 case_events, 248 workflow_commands, 36 evidence, 536 assets, 10 memberships và 2 team_members** đều nguyên vẹn. Fingerprint dòng trong snapshot dùng MD5 aggregate, không phải SHA-256; manifest file backup dùng SHA-256.
- Dữ liệu tải được gắn batch `technical-*`, tách khỏi báo cáo vận hành mặc định; giữ lịch sử, không xóa hồ sơ để làm sạch kết quả.

## Kiểm thử đã thực hiện

| Kiểm tra | Kết quả |
| --- | --- |
| API unit/policy | 61 đạt, 9 integration được skip khi không cấp DB riêng |
| Web unit | 20 đạt |
| Script unit | 56 đạt |
| PostgreSQL/HTTP phòng đồng thời | Đạt, database riêng, 40 người gửi |
| PostgreSQL/HTTP/Mailpit vận hành | Đạt: lease đồng thời, kênh email/in-app, opt-out/thu hồi quyền, timeout, gửi chưa rõ kết quả/redrive, revision/replay bảo trì và quyền chi phí/metrics |
| Integration in-app hiện hữu | 14 đạt trên database riêng |
| G01 thật | 9/9; kiểm bổ sung v4: 3/3 (tuyến tiếp nhận, SLA, dự toán/hash, phân tách người duyệt, vượt dự toán, quét ảnh và nghiệm thu) |
| Trình duyệt thật + SSO | QR điền sẵn sau đăng nhập, không tự gửi; dashboard admin, người nhận email, lịch sử bảo trì, chặn non-admin |
| Bản in QR | MCC: 14 phòng, 4 trang; đối chiếu hyperlink đúng ID nội bộ, xem ảnh render từng trang |
| SMTP trên SIU đang chạy | Thư giao việc đến Mailpit, không chứa tiêu đề/mô tả case; case thử đã nghiệm thu; địa chỉ thử đã opt-out |
| Build, source/API/image pins, license và dependency audit | Đạt; 206 package kiểm giấy phép; dependency production: 1 low, không moderate/high/critical |

Bảo trì dùng ngày của múi giờ cơ sở và trả ngày dạng YYYY-MM-DD; integration chạy PostgreSQL ở múi giờ khác để kiểm tra. Các biên bản thử dùng DB riêng, không ghi bảo trì giả vào 536 tài sản đang có.

## Tải qua chuỗi thật

Docker: **12 CPU, 7785 MiB RAM**. Mỗi mức tạo phiên OIDC mới bằng cùng tài khoản reporter reference; không phải 50 tài khoản cá nhân. Mỗi phiên tạo/đọc/rút case qua gateway/API/Core/Flowable. Sau nhóm này có một luồng qua bốn vai trò, upload/quét ảnh RGB 640×640 **1.229.883 byte** rồi nghiệm thu; chưa đo 50 upload đồng thời. Quota giữ **300 request/phút/IP chung**, không retry để che 429. Các mức cách nhau 65 giây.

p95 tính cho các request đo được trong mức (gồm login/polling/giám sát), không phải thời gian hoàn tất một hồ sơ. Ngưỡng 15 giây chỉ dùng chẩn đoán lượt chạy, chưa phải SLO trường chấp thuận.

### Nhịp đọc workflow 3 giây như giao diện

| Phiên đồng thời | Hoàn tất | p95 request (ms) | Lỗi HTTP | 429 | Upload → quét sạch (ms) | Pool chờ cao nhất lấy mẫu |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 10/10 | 2736 | 0 | 0 | 2433 | 1 |
| 25 | 25/25 | 3847 | 0 | 0 | 2301 | 19 |
| 50 | 50/50 | 6437 | 0 | 0 | 2234 | 57 |

Kết quả tổng: **đạt ngưỡng chẩn đoán của lượt chạy**. Số liệu ở `test-results/operations/real-load.json`; bài chạy `pnpm test:load:real`.

### Nhịp dồn 0,5 giây

| Phiên đồng thời | Hoàn tất trong lượt đo | p95 request (ms) | Lỗi HTTP | 429 | Upload → quét sạch (ms) | Pool chờ cao nhất lấy mẫu |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 10/10 | 3246 | 0 | 0 | 2277 | 1 |
| 25 | 25/25 | 5397 | 0 | 0 | 2418 | 19 |
| 50 | 32/50 | 5894 | 20 | 20 | Không hoàn tất | 43 |

Mức 50 **chưa đạt**: 20 phản hồi 429 đều từ APISIX. Cả 50 lệnh rút được nhận nhưng 18 phiên bị chặn ở bước đọc xác nhận; chỉ 32/50 xác nhận xong trong cửa sổ đo. Luồng ảnh của mức này bị chặn ngay khi tạo. Sau cửa sổ quota, đối chiếu database xác nhận toàn bộ 87 case của lượt này đã `closed/ready`. Không coi việc cuối cùng đóng được case là xóa lỗi của bài tải.

Đây là bằng chứng về khuếch đại request do polling và rủi ro nhiều người cùng IP trường. Chưa có căn cứ khẳng định sức chịu tải production hoặc tăng quota hàng loạt. Lượt smoke trước dùng ảnh rất nhỏ đã đạt cả 50 phiên; dùng kết quả ảnh 1,2 MB và nhịp đọc nêu trên để đánh giá rõ hơn.

Tái chạy nhịp dồn trong PowerShell:

```powershell
$env:LOAD_PROJECTION_POLL_MS='500'
pnpm test:load:real
Remove-Item Env:LOAD_PROJECTION_POLL_MS
```

## Việc tiếp theo

1. Chốt SLO, số tài khoản thực, mức hoạt động cùng lúc và tải upload; kiểm nhiều người sau NAT. Đánh giá quota theo danh tính đã xác thực và nhịp polling trước khi đổi cấu hình.
2. Cấp URL mà điện thoại truy cập được, cấu hình OIDC tương ứng và thử quét QR ở hai tòa. Loopback hiện tại chưa dùng để dán QR tại trường.
3. Khi có máy chủ SMTP, thay override Mailpit theo runbook và thử với danh sách người nhận đã xác nhận. Hiện chưa cấu hình gửi email thật.
4. Nối metrics có xác thực với hệ giám sát và cảnh báo bên ngoài; bổ sung dung lượng object store, backup gần nhất, lịch phục hồi và SLO. Hiện có dashboard/export, chưa có Prometheus/Grafana/alert receiver được triển khai thêm.
5. Pilot các vai trò, đưa dữ liệu kiểm kê/bảo trì đã xác nhận vào hệ thống; sau đó bổ sung 13 tên phòng và màn quản trị tòa/tầng.

Chi tiết API, cấu hình và cách sử dụng: [OPERATIONS-V4-QR-SMTP.md](OPERATIONS-V4-QR-SMTP.md). Các report runtime chứa bằng chứng ở `test-results/operations/`, được ignore trong Git; source các bài kiểm tra được commit để tái chạy.
