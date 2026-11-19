<!-- SPDX-License-Identifier: Apache-2.0 -->
# Danh mục phòng SIU từ room.txt

Nguồn: [room.txt](../surveys/room.txt), gồm 71 phòng có mã và 7 khu vực chưa có mã. Phòng thiếu tên vẫn được nhập với tên hiển thị bằng mã phòng. Khu vực thiếu mã được giữ nguyên tên và tầng trong dữ liệu nguồn và thông tin tòa nhà; không tự đặt mã phòng.

## Tích hợp và cập nhật

1. Chỉnh `data/surveys/room.txt` để bổ sung tên, giữ nguyên mã phòng.
2. Chạy `pnpm siu:rooms:prepare`, rồi `pnpm siu:rooms:verify`.
3. Build và triển khai API/web cùng phiên bản. API chạy migration 27 và tự đồng bộ khi khởi động cho institution có `branding.code='siu'`. `configure-siu.mjs` cũng đồng bộ sau khi cấu hình SIU.

Prepare tạo CSV/JSON nhập, bằng chứng tầng/dòng nguồn, module dữ liệu cho API/web và bản nguồn tải về từ giao diện. Module được đóng gói cùng ứng dụng, không phụ thuộc đường dẫn room.txt trên máy chủ. Verify phát hiện dữ liệu sinh chưa cập nhật.

Checksum nguồn chuẩn hóa xuống dòng về LF để kết quả giống nhau khi clone trên Windows và Linux; không chuẩn hóa hoặc tự bổ sung tên phòng.

Đồng bộ chạy trong transaction, dùng cùng advisory lock với nhập danh mục. Checksum ngăn việc ghi lại mỗi lần khởi động; nhiều API khởi động đồng thời không tạo trùng phòng. Nguồn thay đổi được đồng bộ ở lần khởi động tiếp theo. Không xóa phòng, tài sản, hồ sơ, tệp, command, notification hoặc lịch sử cũ. Bỏ dòng khỏi nguồn không tự xóa phòng.

Mã trong `campus_room_aliases` được ánh xạ về ID nội bộ cũ để giữ lịch sử. Nếu mã đồng thời là ID của phòng khác, báo `ROOM_ALIAS_CONFLICT` và rollback toàn bộ. Tầng lấy từ nguồn: hầm, trệt, M, tầng số và thượng; không suy tầng từ mã (`DOA501` thuộc tầng thượng). Metadata chưa biết như sức chứa, đơn vị, công năng và kiểm kê không được tự tạo. Metadata demo có sẵn vẫn được giữ.

## Bổ sung tên qua danh mục

Admin → G01 → Cài đặt → Danh mục phòng và thiết bị → nhập CSV:

```csv
building,roomId,roomName,assetId,assetName
McCarthy Campus,MCC101,Tên phòng bổ sung,,
```

API: `POST /api/g01/catalog/import` với `{rows}`, sau đó gửi cùng rows và `previewToken`. Tối đa 150 dòng; CSV dưới 64 KB. `roomName` được để trống, null hoặc bỏ qua trong JSON. Nhập hàng chỉ có mã giữ tên đã bổ sung. Cùng mã cập nhật phòng hiện có; `roomMappings` cung cấp ID nội bộ để tạo hồ sơ. Thiết bị phải có cả mã và tên hoặc để trống cả hai. Preview cũ bị chặn 409 khi dữ liệu đích đã đổi.

Sau khi bổ sung tên qua giao diện, nên cập nhật room.txt để thông tin tòa/tầng công khai cũng hiện tên mới sau lần build tiếp theo. Nguồn không thay đổi sẽ giữ nguyên tên quản trị cập nhật. Khi nguồn thay đổi, dòng vẫn chỉ có mã tiếp tục giữ tên đã bổ sung trong database; dòng có tên rõ ràng cập nhật theo nguồn.

## Báo sự cố

Tìm theo mã, tên, tòa hoặc tầng, hỗ trợ tiếng Việt không dấu. Nhóm thiết bị: **Điều hòa**, **Máy chiếu**, **Máy tính & loa**. Có thể chọn thêm tài sản kiểm kê đã biết. Nhóm thiết bị lưu riêng trên hồ sơ, audit và export; không tạo tài sản kiểm kê giả. Đổi phòng đặt lại thiết bị. Danh mục mặc định hiển thị phòng từ room.txt; bật “Gồm phòng demo/lịch sử” để xem thêm các phòng cũ vẫn được giữ trong database. Hồ sơ cũ giữ asset ID; gửi bổ sung cập nhật nhóm thiết bị qua durable command.

## Kiểm thử

```powershell
pnpm siu:rooms:verify
pnpm siu:rooms:audit
pnpm -r typecheck
pnpm -r --if-present test
node --test scripts/test/*.test.mjs
pnpm test:rooms:browser
pnpm test:rooms:concurrency
```

`siu:rooms:audit` ghi `test-results/rooms/data-quality.json` và
`data-quality.md`, liệt kê chính xác phòng thiếu tên và khu vực thiếu mã. Gate
thất bại nếu số khoản nợ dữ liệu tăng, provenance đổi trạng thái ngoài quy
trình hoặc nguồn tự sinh tài sản kiểm kê. Báo cáo đạt chỉ xác nhận cấu trúc và
không thay thế việc người có thẩm quyền SIU xác minh hiện trạng.

Browser cần Chromium của Playwright. Concurrency cần Docker; runner tự tạo PostgreSQL riêng với cổng loopback ngẫu nhiên và schema riêng, rồi dừng container. Không dùng database triển khai. Xem [báo cáo](../../docs/ROOM-CATALOG-TESTS.md).

Bảng `siu-campus-2026-11-06.csv` giữ làm nguồn lịch sử. Các màn hình tầng/phòng hiện tại dùng room.txt; không trộn số lượng hai nguồn.
