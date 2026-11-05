# Nghiệp vụ đại học trong SchoolOps 0.2.0-rc.2

G01 v3 dùng gói `g01@3.0.0`, G03 dùng `g03@2.0.0` và SDK Core là `0.1.0-rc.4`. Phiên bản đã gắn trên hồ sơ cũ tiếp tục chạy. Bản cài sạch bắt đầu với các gói tương thích v1. Chạy bộ tạo dữ liệu demo hoặc nạp và kích hoạt hai gói mới để thử tính năng bổ sung.

## G01 từ báo hỏng đến bàn giao

1. Quản trị kỹ thuật mở Gói nghiệp vụ → Cấu hình tiếp nhận cơ sở vật chất. Nhập và xem trước danh mục CSV, tạo tổ và thêm thành viên, kiểm tra tuyến trước khi áp dụng. Thiết bị ưu tiên trước phòng và tuyến mặc định.
2. Người báo tạo hồ sơ và đề xuất ưu tiên. Hồ sơ nằm trong tổ tiếp nhận cho tới khi một điều phối viên nhận. Lịch phản hồi dùng giờ Việt Nam. Hệ thống ghim lịch khi tạo hồ sơ và nhắc các ca chưa phản hồi tới hạn.
3. Điều phối viên xác minh rồi giao kỹ thuật viên hoặc tổ xử lý, người nghiệm thu và hạn hoàn thành. Nếu người phụ trách đổi ca, ghi lý do để chuyển người. Điều phối viên cùng tổ có thể tiếp quản hồ sơ. Người bị xóa khỏi tổ mất quyền điều phối của tổ đó.
4. Kỹ thuật viên nhận việc và ghi chẩn đoán. Nếu phải chờ vật tư, bảo hành, nhà cung cấp hoặc tiếp cận phòng, ghi ngày xem lại. Với phương án cần kinh phí hoặc thuê ngoài, gửi dự toán để người nghiệm thu được chỉ định duyệt trước khi ghi kết quả sửa.
5. Tải ảnh đã quét sạch ở vòng sửa hiện tại rồi gửi nghiệm thu. Nếu bị trả lại, ghi kết quả mới và tải ảnh thuộc vòng mới. Người nghiệm thu kiểm chức năng, xác nhận bàn giao và đóng hồ sơ.
6. Tại bước xác minh, điều phối viên có thể đóng ca không xác nhận được lỗi hoặc liên kết với hồ sơ gốc khi trùng. Người báo có thể rút trước khi giao việc. Ca tái phát tạo hồ sơ mới liên kết ca đã sửa. Thống kê tách kết quả đã khắc phục khỏi các lý do đóng khác.

Lịch mặc định là thứ hai đến thứ sáu, 08:00–17:00. Mức thường, cao và khẩn lần lượt có 480, 120 và 30 phút làm việc để phản hồi. Lịch hiện chưa có ngày nghỉ lễ. Cấu hình giờ và mô hình duyệt dùng cho bản thử. Đầu mối của trường cần xác nhận trước khi áp dụng thực tế.

## G02 và G03

G02 hiển thị nguồn phát lại, bản tin đang chờ phân công và dữ liệu đã cũ. Quản trị kỹ thuật có thể xem hàng đợi và đổi cán bộ qua API cấu hình được ghi audit. Xem [vận hành G02](G02-ROUTING.md).

G03 v2 ghi loại nguy cơ vật lý và mức khẩn. Cán bộ ghi biện pháp ban đầu trước khi tiếp nhận. Ca khẩn yêu cầu xác nhận đã liên hệ đầu mối trực của trường. Quy trình khẩn cụ thể chờ nhà trường xác nhận. Ghi chú nội bộ chỉ hiện với cán bộ có quyền trên chính hồ sơ và được lưu riêng khỏi phản hồi của người báo.

## Dữ liệu và tài khoản thử

Chạy lệnh sau trong checkout SchoolOps đã kết nối Core. Dùng cặp dự án và cổng riêng có tên chứa `demo`, `trial` hoặc `check`.

```powershell
node scripts/seed-university-demo.mjs --isolated-demo <duong-dan-checkout-core>
```

Lệnh kiểm tra revision đang chạy, kích hoạt gói và tạo ba ca mẫu với khóa chống gửi trùng. Các tài khoản `reporter`, `coordinator`, `technician`, `approver`, `admin` và tài khoản G02/G03 dùng mật khẩu `DEMO_PASSWORD` trong `.env` của bản cài thử. Tài khoản `coordinator_backup`, `technician_backup`, `approver_backup` và `environment_backup` dùng cùng mật khẩu demo.

Nguồn tham khảo, giấy phép được ghi nhận và ba tình huống giả lập nằm trong [manifest dữ liệu](../packs/demo/university-scenarios.json). Hồ sơ thử dùng tên và số liệu giả lập. Phản hồi của người dùng mục tiêu được ghi riêng sau lượt thử.
