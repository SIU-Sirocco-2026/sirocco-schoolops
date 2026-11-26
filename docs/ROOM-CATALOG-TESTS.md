<!-- SPDX-License-Identifier: Apache-2.0 -->
# Kiểm thử danh mục phòng — 18/11/2026

## File kiểm thử

- `apps/api/test/room-source.integration.test.ts`: PostgreSQL và HTTP thật, engine theo contract mô phỏng.
- `scripts/test-room-concurrency.mjs`: tự tạo và thu hồi PostgreSQL Docker riêng; log tại `test-results/rooms/concurrency.log`.
- `apps/web/test/room-fields.browser.mjs`: Chromium chạy form React thật qua Vite; ảnh tại `test-results/rooms/report-fields.png`.
- `apps/web/test/campus-survey.test.ts`: nguồn lịch sử và các màn hình tầng hiện tại.
- `scripts/test/siu-room-catalog.test.mjs`: mã, tên, phòng thiếu tên và nguồn không hợp lệ.

## Tình huống đã kiểm

- Đồng bộ 71 phòng, giữ phòng thiếu tên, đúng tầng hầm/M/thượng; bảo toàn 7 khu vực chưa có mã trong dữ liệu và thông tin tòa.
- 8 lượt đồng bộ đồng thời, migration chạy lại, tài sản cũ không đổi; alias LEW101 vẫn dùng ID A101.
- 40 tài khoản gửi HTTP đồng thời, 40 ID và mã hồ sơ duy nhất, không lỗi.
- 12 yêu cầu cùng người và idempotency key chỉ tạo 1 hồ sơ; đổi nhóm thiết bị với cùng khóa bị chặn 409.
- Chặn đọc chéo giữa người báo, thiết bị của phòng khác và nhóm thiết bị không hợp lệ.
- Nhận xử lý → yêu cầu bổ sung → đổi phòng sang tầng M, đổi nhóm thiết bị → gửi lại. Kiểm tra dữ liệu sau durable command. Hai yêu cầu cùng revision: 1 thành công, 1 bị chặn 409.
- 10 commit cùng preview có thay đổi tên: 1 thành công, 9 bị chặn vì preview cũ.
- Bổ sung tên rồi nhập lại dữ liệu chỉ có mã hoặc đồng bộ lại nguồn vẫn giữ tên đã hoàn thiện.
- Browser: tìm tên, mã, tiếng Việt không dấu; chọn phòng thiếu tên; nhóm thiết bị; đổi phòng đặt lại thiết bị; tìm không có kết quả vẫn giữ lựa chọn trước.

## Diễn giải tải đồng thời

Lượt cuối sau điều chỉnh ngưỡng chờ: 40/40 yêu cầu thành công, p50 4.261 ms, p95 4.309 ms, không mất/trùng hồ sơ. Build và typecheck API/web đạt; 19 test web, 55 test script và 58 test API đạt. Bộ API có 8 bài integration bỏ qua vì thiếu cấu hình môi trường; bài room-source được chạy riêng với PostgreSQL Docker và đạt. Một bài scanner gặp ECONNRESET khi chạy toàn bộ song song, sau đó chạy riêng và chạy toàn bộ API tuần tự đều đạt.

Các lượt đo cục bộ với 40 yêu cầu có p95 khoảng 2,1–7,5 giây, phụ thuộc tải máy khi chạy test/build khác. Các lượt đạt không có mất/trùng hồ sơ. Một lượt chạy cùng nhiều bộ kiểm tra khác gặp timeout kết nối khi pool dùng ngưỡng chờ 5 giây của Core. SchoolOps đã đặt ngưỡng mặc định 15 giây (pool vẫn 10 kết nối), có thể cấu hình bằng `SCHOOLOPS_DB_POOL_WAIT_MS` trong khoảng 1.000–60.000 ms; kiểm thử được chạy lại sau điều chỉnh. Log mỗi lượt ghi số người, tổng thời gian, p50 và p95.

Kết quả xác nhận transaction, unique constraint, optimistic revision và advisory lock trong phạm vi thử. Engine là contract double; chưa đo độ trễ thực qua SSO, Core, Flowable, lưu tệp và quét virus. Chưa dùng kết quả này để cam kết số người đồng thời hoặc SLA production. Cần đo lại toàn chuỗi trên hạ tầng mục tiêu với dữ liệu và kiểu tải thực tế.

Chạy lại: `pnpm test:rooms:concurrency` và `pnpm test:rooms:browser`. Nguồn code được cập nhật; chưa triển khai vào các môi trường đang chạy.
