# Báo cáo G01 và gói hồ sơ

Báo cáo G01 chọn nhóm hồ sơ theo ngày tạo tại Việt Nam. Kỳ mặc định là 30 ngày. API trả lại from, to và asOf để mở cùng kỳ ở danh sách nguồn. Quyền được kiểm theo vai trò và liên kết hồ sơ tại thời điểm đọc. Bộ ca kỹ thuật và hồ sơ đã lưu trữ bị loại khỏi nhóm mặc định. Số bị loại chỉ tính trong phạm vi người đang xem.

Báo cáo dùng phút thực giữa các mốc trong hồ sơ và audit. Đồng hồ SLA là một phép đo riêng theo lịch đã ghim. Mỗi chỉ số thời lượng trả số mẫu đủ mốc, số thiếu mốc, trung bình và các phân vị. Khi chưa có mẫu, giá trị thời lượng là null. Trạng thái đóng phân biệt đã xử lý, từ chối, rút, trùng và đóng chưa xử lý. Tái phát là liên kết được người dùng ghi với ca đã xử lý trước đó. Đây là số ca được liên kết trong hệ thống.

Ảnh hưởng sử dụng được gộp theo sự cố gốc và phạm vi phòng hoặc thiết bị. Các khoảng trùng được tính một lần. Nếu nhóm thiếu thời điểm bắt đầu hoặc kết thúc đã xác nhận, báo cáo đếm nhóm đó vào phần thiếu mốc. Các chỉ số phản ánh hồ sơ và bộ dữ liệu được nhập trong môi trường đang dùng.

Người có quyền xem hồ sơ G01 có thể tải gói JSON gồm manifest, hồ sơ, định nghĩa gói, lịch sử thao tác, lịch sử ảnh hưởng sử dụng và các tệp đã quét sạch. Manifest ghi số tệp chưa sạch bị loại. Trình xuất có phạm vi G01.

Kiểm gói tại máy người nhận bằng Node.js.

```sh
node scripts/verify-case-evidence.mjs /path/to/schoolops-case.json
```

Trình kiểm đọc manifest và từng entry, giải mã bytes, kiểm kích thước, SHA-256 và liên kết phiên bản. Một checksum phát hiện nội dung đổi so với manifest. Người có thể sửa cả gói có thể tính lại checksum. Giữ bản manifest hoặc checksum đối chiếu từ nguồn tin cậy nếu cần xác nhận nguồn gốc. Gói xuất giữ dữ liệu nguồn tại chỗ và giới hạn 32 MiB bytes giải mã, tối đa 512 entry.

## Truy vết thao tác ghi

Phản hồi POST tạo hồ sơ, chuyển bước hoặc tải tệp có header `X-SchoolOps-Request-Id`. Lưu mã đó khi cần báo lỗi. Lịch sử hồ sơ giữ mã của yêu cầu đã được nhận, command và tiến trình. Lượt gửi lại có mã yêu cầu mới. Command gốc và kết quả của nó giữ nguyên khi cùng khóa gửi và cùng nội dung được chấp nhận.

Với connector 2.0, event hoàn tất workflow ghi mã operation tương ứng. Người vận hành dùng credential của client để đọc trạng thái operation tại Core. Event tải tệp giữ mã yêu cầu, mã tệp, checksum và task. Event gửi nghiệm thu liên kết bằng chứng đã kiểm cho đúng task. Người dùng chỉ đọc lịch sử trong phạm vi quyền hồ sơ. Giữ token, mật khẩu và URL ký ngoài log hoặc tài liệu bàn giao.
