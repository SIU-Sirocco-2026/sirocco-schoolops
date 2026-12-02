<!-- SPDX-License-Identifier: Apache-2.0 -->
# G01 v4, giám sát, QR và bảo trì — 18/11/2026

Không thay tên 13 phòng còn thiếu. Đợt này mở rộng các mục vận hành còn lại trên nhánh `feat/van-hanh-v4-qr-giam-sat`.

## G01 v4

Gói 4.0.0 đã được validate/install qua API và kích hoạt cho hồ sơ mới trong SIU local. Hồ sơ cũ giữ nguyên pack/schema/workflow đã ghim. Cấu hình SIU local đặt `SIROCCO_G01_BOOTSTRAP_VERSION=4.0.0`; cơ chế bootstrap không tự thay active pack đã có.

Đã chạy luồng thật qua Identity, gateway, Core và Flowable: tiếp nhận theo tổ, người điều phối nhận xử lý, SLA và phản hồi đầu tiên, giao kỹ thuật viên, chẩn đoán, dự toán có revision/hash, phân tách người lập/người duyệt, số thực tế vượt dự toán cần duyệt lại, ảnh được quét sạch và nghiệm thu. Không tự đặt hạn mức duyệt của trường; cơ chế `SIROCCO_G01_APPROVAL_LIMITS_JSON` hiện có vẫn áp dụng nếu được cấu hình.

```powershell
pnpm demo:verify:g01
pnpm demo:verify:v4
```

Hai lệnh tạo hồ sơ tổng hợp trong môi trường reference; không dùng để nghiệm thu người dùng thật hoặc chạy trên dữ liệu live.

## Giám sát vận hành

Admin mở **Giám sát vận hành** từ menu. Có nhịp worker, dung lượng database, thời gian truy vấn, số kết nối/chờ pool, hàng đợi workflow, quét tệp và thông báo theo kênh. Truy vấn thống kê có giới hạn thời gian; giao diện làm mới mỗi 15 giây khi đang mở và không tạo các lượt polling chồng nhau.

Ngưỡng cảnh báo ban đầu: worker quá 20 giây; command bị chặn hoặc hàng đợi quá 120 giây; scan lỗi; delivery dead-letter. Đây là ngưỡng chẩn đoán ban đầu, cần đối chiếu SLO của đơn vị. Số liệu nghiệp vụ chỉ tổng hợp G01; không trả tên, nội dung, ID case hoặc số liệu G03 cho technical admin.

- `GET /api/operations/status`: JSON tổng hợp, yêu cầu admin hiện hành.
- `GET /api/operations/metrics`: Prometheus text exposition với cùng quyền; không phải endpoint công khai.

Có thể nối scraper có cơ chế cấp token hợp lệ. Đợt này chưa triển khai thêm Prometheus/Grafana hoặc kênh gửi cảnh báo bên ngoài.

## QR theo phòng

Vào **Cơ sở & thiết bị → Phòng & không gian**. Có QR từng phòng và nút **In QR các phòng đang lọc**. Chọn tòa/tầng trước khi in để có đúng tập phòng. Thư viện QR được tải khi mở bản in và chạy hoàn toàn trong trình duyệt.

Liên kết có dạng `/?view=g01&report=new&room=ID_NOI_BO`. Không nhúng token hoặc dữ liệu hồ sơ vào QR. Người quét phải đăng nhập và có quyền báo sự cố; ứng dụng đối chiếu ID với danh mục hiện hành rồi điền sẵn phòng. Không tự gửi hồ sơ. Đổi tên phòng giữ nguyên liên kết vì QR dùng ID nội bộ.

Trong hộp in, đặt **Địa chỉ ứng dụng khi quét** thành URL mà điện thoại có thể truy cập. Cấu hình hiện tại bind loopback, nên `localhost:3001` chỉ phục vụ máy đang chạy ứng dụng. Đưa QR vào sử dụng tại trường cần một địa chỉ mạng/tên miền truy cập được, cùng cấu hình OIDC tương ứng; chưa có thử nghiệm quét bằng điện thoại vật lý trong đợt này.

## SMTP và hộp thư cục bộ

### Bổ sung ngày 30/11/2026: email cá nhân và cấu hình Gmail

Mọi membership đang hoạt động có thể dùng **Email của tôi** ở giao diện tác nghiệp hoặc admin. API `GET/PUT /api/me/email-preferences` lấy subject từ phiên đăng nhập, không nhận ID người khác. Lưu contact/consent và audit trong một transaction, kiểm revision và khóa membership để bảo vệ cập nhật đồng thời. Role chưa có sự kiện email được lưu địa chỉ nhưng UI thông báo chưa có email nghiệp vụ tương ứng. Màn admin chỉnh người nhận G01 được giữ nguyên.

Migration **30** sửa ràng buộc `notification_deliveries_event_type_check` để hỗ trợ ba sự kiện email vòng đời đã có trong worker: `g01.case.created`, `g01.supplement.requested`, `g01.case.closed`. In-app vẫn chỉ chấp nhận sự kiện giao việc theo contract hiện tại; dữ liệu hiện có được giữ.

Để cấu hình Gmail, đặt `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_ALLOW_INSECURE_LOCAL=false`, `SMTP_FROM` và `SMTP_USER` là địa chỉ gửi. Bật Xác minh 2 bước của Google và dùng **App Password** trong `SMTP_PASSWORD`, bỏ khoảng trắng phân nhóm. Không dùng mật khẩu đăng nhập thường và không commit credential. Đặt `APP_PUBLIC_ORIGIN` là URL ứng dụng người nhận truy cập được; kiểm SMTP authentication trước khi bật `SMTP_ENABLED=true`.

Nếu có `.local/compose.override.json` cho Mailpit, đổi các override SMTP của API/worker sang đọc biến `.env` trước khi triển khai; không xóa các cấu hình dịch vụ khác. Mailpit có thể được giữ để xem lịch sử cục bộ nhưng worker cấu hình Gmail sẽ không gửi đến Mailpit. Thông tin Mailpit trong các đoạn bên dưới mô tả deployment ngày 18/11, không tự phản ánh cấu hình sau thay đổi.

Kiểm riêng: `node apps/web/test/email-preferences.browser.mjs` (7 vai trò), `node scripts/test-operations.mjs` (PostgreSQL/SMTP local, contact cá nhân, revision, audit, thu hồi quyền và các luồng email hiện hữu). Không dùng mail thật cho integration fixtures.

SMTP mặc định tắt. G01 tạo email giao việc cho kỹ thuật viên và email vòng đời cho người báo ở ba mốc: tiếp nhận, yêu cầu bổ sung và đóng hồ sơ. Người nhận phải được quản trị ghi địa chỉ đã xác nhận và bật đồng ý nhận thư trong màn giám sát. Địa chỉ/consent có revision và audit; worker kiểm lại vai trò, quyền case, membership và opt-in ngay trước lần gửi. Email chỉ chứa loại cập nhật, mã hồ sơ, thời gian và URL cần đăng nhập; không chứa tiêu đề, mô tả hoặc bằng chứng.

Theo lựa chọn người dùng, SIU local dùng Mailpit, không cấu hình relay ra Internet. Giao diện hộp thư ở http://localhost:18025; cổng SMTP không mở ra host. Mailpit chạy trong network ứng dụng với volume riêng. Overlay tùy chọn nằm ở `compose.smtp-local.yaml`; môi trường SIU hiện dùng bản tương ứng trong `.local/compose.override.json`, nên `pnpm siu:up` giữ chế độ kiểm thử này.

Ví dụ cho một môi trường reference khác:

```powershell
docker compose -f compose.yaml -f compose.connected.yaml -f compose.smtp-local.yaml up -d mailpit api worker
```

Để chuyển sang SMTP thật sau này, bỏ phần override Mailpit của API/worker trước, rồi cấu hình các biến `SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD`, `APP_PUBLIC_ORIGIN` theo `.env.example`. Nếu file override chứa cấu hình khác, giữ các phần đó. Không đưa thông tin đăng nhập vào Git. STARTTLS bắt buộc khi không dùng TLS trực tiếp; chế độ không mã hóa chỉ được cho phép với hộp thư local đã chỉ định.

### Khôi phục delivery

In-app và email có claim riêng. Email gửi tối đa hai delivery trong một batch để chừa kết nối cho workflow và scanner; mỗi lần gửi có thời hạn tuyệt đối 15 giây. Lỗi kết nối chắc chắn chưa gửi được sẽ retry có giới hạn/backoff. Lần gửi chưa rõ kết quả, hoặc worker chết khi đã nhận một lượt gửi, chuyển dead-letter thay vì tự gửi lại.

Message-ID ổn định hỗ trợ đối soát, không phải bảo đảm exactly-once của SMTP. Operator cần kiểm tra hộp thư trước khi redrive một delivery `SMTP_DELIVERY_UNCERTAIN`; request phải có `reason`, idempotency key và `acceptDuplicateRisk: true`. Cờ xác nhận được ghi audit. Quyền `can_view`/`can_redrive` vẫn là grant riêng, không tự cấp cho admin.

## Biên bản bảo trì và kiểm kê

Hồ sơ kiểm kê tài sản đã có tiếp tục dùng nguyên trạng. Trong chi tiết tài sản, admin có thể ghi biên bản bảo trì: ngày đã thực hiện, ngày tiếp theo, nội dung, chi phí nếu biết. Mỗi biên bản được thêm vào lịch sử; cập nhật lịch tài sản và audit trong cùng transaction.

Không coi chi phí chưa biết là 0. Chặn ngày ở tương lai, trước ngày mua hoặc trước lần bảo trì gần nhất. Revision bảo vệ cập nhật đồng thời; gửi lại cùng key/nội dung không tạo thêm bản ghi. Nhân sự có quyền xem tài sản đọc được lịch sử, nhưng chi phí chỉ trả cho admin. Migration 28 không sửa hoặc xóa các hồ sơ kiểm kê cũ.

## Đo tải thật và kiểm chứng

```powershell
pnpm test:operations
pnpm test:rooms:concurrency
pnpm demo:verify:operations-ui
pnpm demo:verify:smtp-local
pnpm test:load:real
```

`test:operations` tự tạo PostgreSQL và Mailpit riêng, kiểm email giao việc và ba email vòng đời, opt-out/thu hồi quyền, claim đồng thời, timeout, uncertain-send/redrive, lịch sử bảo trì, replay/revision và quyền metrics. Không dùng database SIU cho bài integration này.

`test:load:real` chỉ nhận môi trường `dataMode=reference`, tạo dữ liệu tổng hợp, chạy mức 10/25/50 phiên OIDC đồng thời qua gateway/API/Core/Flowable. Các phiên tải dùng tài khoản reporter reference; đây không phải 50 tài khoản cá nhân khác nhau. Mỗi mức có thêm một luồng đầy đủ qua bốn vai trò, upload/quét ảnh và nghiệm thu sau nhóm tạo/rút hồ sơ. Ảnh RGB tổng hợp 640×640 khoảng 1,2 MB; bài này chưa đo 50 lượt upload đồng thời. Các mức cách nhau hơn một cửa sổ quota; không thay giới hạn gateway 300 request/phút theo IP chung, không tự retry để che lỗi 429.

Report ghi p50/p95 từng thao tác, lỗi, 429, thời gian scan, mẫu pool/worker và cấu hình CPU/RAM Docker. Ngưỡng p95 15 giây là ngưỡng chẩn đoán cho lượt chạy, không phải SLO trường đã nghiệm thu. Có thể đặt `LOAD_DIAGNOSTIC_P95_MS` trước khi chạy. Case của lượt tải được gắn batch `technical-*`, không xóa lịch sử và được tách khỏi danh sách/báo cáo vận hành mặc định.

Nhịp đọc workflow mặc định là 3 giây như giao diện. Đặt `LOAD_PROJECTION_POLL_MS=500` để kiểm tải do polling dồn; báo cáo giữ nguyên lỗi và dữ liệu lấy mẫu dù lượt đọc trạng thái cuối bị chặn. Kết quả thực tế hai chế độ ở [biên bản triển khai](DEPLOYMENT-OPERATIONS-2026-11-18.md).

Kết quả cục bộ nằm trong `test-results/operations/` và `test-results/rooms/operations.log`. Các file runtime, email thử, token và backup không được commit. Trước vận hành thật vẫn cần chốt quy mô mục tiêu, người dùng/địa chỉ SMTP, chính sách bảo trì, lịch/SLA và kiểm thử thiết bị/mạng thực tế.
