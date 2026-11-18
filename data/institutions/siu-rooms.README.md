<!-- SPDX-License-Identifier: Apache-2.0 -->
# Nhập danh sách phòng SIU do người dùng cung cấp

Nguồn là [room.txt](../surveys/room.txt). Danh sách này do người dùng cung cấp; chưa có xác minh độc lập rằng từng mã/tên/phòng phản ánh hiện trạng. Không gộp thành số liệu khảo sát ở `siu-campus-2026-11-06.csv`: hai nguồn có thời điểm/phạm vi khác nhau.

Chạy `pnpm siu:rooms:prepare` để tạo lại dữ liệu và `pnpm siu:rooms:verify` để đối chiếu file với nguồn. Hai lệnh chỉ làm việc với file, không kết nối database.

- [siu-rooms.import.csv](siu-rooms.import.csv): 71 phòng có mã rõ ràng, dùng cho giao diện nhập CSV G01.
- [siu-rooms.import.json](siu-rooms.import.json): cùng dữ liệu cho API preview/commit.
- [siu-rooms.source.json](siu-rooms.source.json): checksum nguồn, dòng nguồn/tầng và 7 khu vực chưa có mã; các khu vực này chưa được đưa vào import.

Không đặt mã cho địa điểm thiếu mã, không suy đoán sức chứa, tầng số, lịch bảo trì, thiết bị hoặc nhân sự. Mỗi hàng import để `assetId`/`assetName` là null; G01 hỗ trợ báo sự cố chỉ theo phòng. `MCCG01`, `FLEB02`, `ELIM01` giữ nguyên mã được cung cấp, không đổi sang mã phòng demo.

## Nhập vào ứng dụng

1. Dùng bản SchoolOps đã build với migration 26, kiểm tra Identity/Core và tài khoản quản trị còn enabled.
2. Đăng nhập admin → G01 → cài đặt → Danh mục phòng và thiết bị; chọn CSV UTF-8 nêu trên.
3. Xem trước để đối chiếu phòng trùng ID. Xác nhận chỉ khi danh mục đúng với dữ liệu cần nhập. API tương ứng là `POST /api/g01/catalog/import` với `{rows}`, rồi gửi lại chính rows cùng `previewToken` nhận được để commit.
4. Tạo thử G01 ở một mã vừa nhập, chọn không có thiết bị; xác nhận điều phối/tổ tiếp nhận, kỹ thuật viên và người nghiệm thu được cấp quyền.

Một lô tối đa 150 dòng, CSV dưới 64 KB. Lô lớn cần chia nhỏ và preview/commit từng lô. Nhập lại không tạo phòng/thiết bị trùng ID và không sửa case/event/command/delivery/inbox. Mỗi lần commit được ghi audit danh mục; cùng ID với tên/tòa khác sẽ cập nhật danh mục theo bản đã preview, không tạo một ID mới. Asset ID đã ở phòng khác bị chặn 409. Lỗi định dạng trả 400, stale preview trả 409.

Nếu mã nhập đã là `display_code` trong `campus_room_aliases`, API cập nhật phòng theo ID nội bộ được ánh xạ, không tạo một phòng thứ hai; response `roomMappings` cho biết `importId → roomId`. Case cũ giữ nguyên ID tham chiếu. Nếu đồng thời tồn tại một phòng có ID bằng mã nhập và alias lại trỏ tới phòng khác, API trả `ROOM_ALIAS_CONFLICT` (409), không đoán phòng nào đúng. Đối chiếu ánh xạ trước khi nhập tiếp. Khi gọi API tạo G01, dùng ID từ catalog/roomMappings; mã hiển thị không luôn là ID nội bộ.

Import này nạp danh mục tối thiểu `rooms`/`assets`; không tự tạo `room_details`, campus/building hierarchy, capacity hoặc asset inventory mở rộng. Các trường chưa nhập vẫn chưa biết trong màn quản lý tài sản; muốn lọc theo campus/building mở rộng, cần nạp đúng các bảng master tương ứng. Không tạo giá trị giả để lấp metadata thiếu.

`pnpm siu:setup` và `configure-siu.mjs` phục vụ demo, dùng bố trí 107 phòng giả lập từ `siu.json`; chúng không nhập file 71 phòng này. Không dùng chúng làm lệnh nhập dữ liệu vận hành thật. `seedCampusReference` và cấu hình SIU từ chối ghi đè institution có `data_mode='live'`. Khi chuyển môi trường vận hành, cấu hình institution/live, memberships, identity bindings, team membership và tuyến tiếp nhận theo dữ liệu được quản trị duyệt. Giữ UUID ổn định giữa memberships và các tham chiếu case/team/Identity; không xóa membership/room đang có lịch sử tham chiếu. Notification dùng UUID và quyền hiện tại trong database, không yêu cầu UUID demo.

Đã kiểm ngày 15/11/2026: import 71 phòng, pack 1.0.0 và 4.0.0 giao cá nhân/tổ qua SSO → Core connector v2 → Flowable thật → worker → inbox; đọc chéo bị chặn; import lặp và migration lặp giữ nguyên fingerprint dữ liệu vận hành. SchoolOps dùng database test riêng; nhân sự/nội dung case là giả lập, không nạp hoặc đổi deployment SIU đang chạy. Report cục bộ: `test-results/notifications/seed-connected.json`.
