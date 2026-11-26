<!-- SPDX-License-Identifier: Apache-2.0 -->
# Triển khai SIU và tích hợp room.txt — 18/11/2026

Đã triển khai vào môi trường SIU local có sẵn, giữ nguyên volume:

- SchoolOps: http://localhost:3001
- Đăng nhập: http://localhost:18917
- Core: http://localhost:18927
- Project: `schoolops-siu` và `sirocco-siu`.
- SchoolOps `0.2.0-rc.7`, source `beb87d8e163656a350ba424d08660ec4257b3da0-dirty`; Core `0.1.0-rc.9`. Source tính năng chưa được commit thành bản phát hành clean.

## Thay đổi và bảo toàn dữ liệu

API, worker và web đã được build lại; database đã áp dụng migration 27. Đồng bộ đủ 71 phòng có mã từ room.txt; giữ 7 khu vực chưa có mã trong dữ liệu nguồn/thông tin tòa. Danh mục có tổng cộng 125 phòng vì giữ các phòng demo/lịch sử đã có. Có thể bật “Gồm phòng demo/lịch sử” trên giao diện.

Đã so sánh fingerprint các bản ghi có trước triển khai: 49 case, 458 case event, 194 workflow command, 28 evidence, 536 asset, memberships và team membership đều giữ nguyên. So sánh case loại cột mới `equipment_type` khỏi fingerprint. Hai hồ sơ kiểm thử mới được tạo qua luồng thật và đã đóng; tổng số case sau kiểm là 51. Không còn workflow command pending tại thời điểm kiểm.

Trước triển khai đã tạo các bản dump database và bản sao object store mã hóa, giải mã đối chiếu checksum thành công. Đường dẫn riêng: `.local/deploy-room-20261118/`; khóa nằm ngoài các file archive. Image cũ được giữ bằng tag rollback; manifest ghi image ID. Đây là snapshot phục vụ thay đổi local, không thay thế bản backup/release chuẩn từ source clean hoặc diễn tập restore đầy đủ.

## Kiểm chứng sau triển khai

- Gateway, API, worker, Core và Identity sẵn sàng; các dịch vụ có healthcheck đều healthy.
- 9/9 kiểm thử G01 qua Identity → APISIX → SchoolOps → Core → Flowable thật, gồm role/ACL, replay, trả bổ sung, stale revision, giao cá nhân/tổ, upload/quét bằng chứng và nghiệm thu.
- Kiểm tra nhóm `PROJECTOR` được lưu và trả về đúng trên hai case đã đóng.
- API danh mục có đủ 71 phòng từ nguồn; tầng M và tầng hầm đúng; tải `/data/room.txt` khớp file nguồn.
- Chromium đăng nhập thật: tìm tên/mã/tiếng Việt không dấu, chọn phòng thiếu tên, ba nhóm thiết bị, đổi phòng đặt lại thiết bị, bố cục mobile không tràn ngang.
- Cấu hình khởi động mặc định đã xác thực; `node scripts/siu.mjs status` trả về đúng cặp SIU.

Report cục bộ: `test-results/g01-integration.json`, `test-results/rooms/deployment-preservation.json`, `deployment-catalog.json`, `deployment-browser.json` và ảnh `deployed-report-desktop.png`, `deployed-report-mobile.png`. Các file này nằm trong thư mục Git ignore.

## Vận hành tiếp

```powershell
pnpm siu:status
pnpm siu:stop
pnpm siu:up
```

`.env`, cấu hình connector và `.local/siu.json` đã trỏ về SIU. Cấu hình kiểm thử standalone cổng 18098 trước đó được lưu riêng tại `.local/deploy-room-20261118/standalone-before/`; project thử đã dừng, volume không bị xóa. Ba worker lỗi thuộc các project thử cũ cũng đã dừng để tránh vòng lặp restart chiếm CPU.

G01 đang kích hoạt bản 1.0.0; không tự chuyển sang v4 trong lần triển khai này. Việc kích hoạt v4 cho hồ sơ mới nên có nghiệm thu riêng. Xem [hướng phát triển tiếp theo](NEXT-STEPS-AFTER-ROOM-INTEGRATION.md).
