<!-- SPDX-License-Identifier: Apache-2.0 -->
# Hướng phát triển sau tích hợp room.txt — 18/11/2026

Đối chiếu `HUONG-PHAT-TRIEN-KHA-THI.md` ngày 14/11 với source hiện tại. Đây là thứ tự đề xuất, chưa phải cam kết thời gian. Không cần thay stack đang dùng.

Cập nhật sau đợt vận hành cùng ngày: SIU local đã kích hoạt **G01 4.0.0** sau kiểm thử nghiệp vụ; hồ sơ cũ tiếp tục ghim phiên bản ban đầu. Đã bổ sung giám sát, QR phòng, SMTP thử qua Mailpit và biên bản bảo trì. Chi tiết khả năng hiện có và các giới hạn ở [OPERATIONS-V4-QR-SMTP.md](OPERATIONS-V4-QR-SMTP.md). Việc bổ sung 13 tên phòng được hoãn theo yêu cầu người dùng.

Các mục dưới đây giữ lại đề xuất tại thời điểm vừa tích hợp phòng, trước đợt vận hành. Các việc tiếp theo nên ưu tiên: kiểm thử điện thoại tại trường với URL truy cập được; chốt SLO và xử lý quota IP chung theo số liệu tải; cấu hình SMTP thật khi có máy chủ; nối giám sát/cảnh báo bên ngoài; rồi chạy pilot và bổ sung tên phòng đã được xác nhận.

## 1. Hoàn thiện danh mục vận hành

Đã có: 71 mã phòng từ room.txt, tầng gốc, alias giữ ID lịch sử, CSV preview/commit, nhập phòng thiếu tên và bảo toàn tên đã bổ sung. Còn thiếu: chỉnh tầng/tòa trực tiếp từ giao diện, trạng thái xác nhận dữ liệu, quy trình đối chiếu phòng demo với phòng thực, và quy tắc xử lý phòng ngừng sử dụng.

room.txt hiện còn 13 phòng chỉ có mã, là tập công việc bổ sung tên có thể bắt đầu ngay.

Đề xuất màn quản trị danh mục có danh sách “cần bổ sung tên/metadata”, cập nhật theo revision, audit trước/sau và xuất danh mục. Tách ID nội bộ, mã hiển thị, nguồn dữ liệu và thông tin đã xác nhận. Chỉ gộp phòng khi có mapping rõ ràng và kiểm toàn bộ tham chiếu case/asset/route/usage.

Nghiệm thu: bổ sung tên và tầng không cần build lại; không tạo trùng phòng, không làm đứt lịch sử; hai quản trị viên cùng sửa nhận xung đột rõ ràng. CSV/JSON và giao diện cùng trả một danh mục hiện hành.

## 2. QR phòng và báo sự cố nhanh

Đã có: form báo sự cố, chọn phòng, nhóm thiết bị và đăng nhập OIDC. Đề xuất QR trỏ đến URL phòng ổn định; sau đăng nhập mở form với phòng điền sẵn và xác nhận lại. Có bản in QR theo tòa/tầng, mã vẫn dùng được khi đổi tên phòng.

Nghiệm thu: thử điện thoại thực tại ít nhất hai tòa; quét → đăng nhập → báo lỗi đúng phòng. Không đưa token/thông tin hồ sơ vào QR. QR cũ tiếp tục hoạt động sau đổi tên hoặc bổ sung metadata.

## 3. Đo tải toàn chuỗi và giám sát

Kiểm thử hiện tại có 40 người gửi trên PostgreSQL/HTTP thật nhưng engine mô phỏng. Có phát hiện ngưỡng chờ pool 5 giây dưới tải máy; SchoolOps đã chuyển mặc định sang 15 giây có giới hạn. Điều này không thay thế kiểm thử sức chịu tải.

Đề xuất kịch bản 10 → 25 → 50 người theo các vai trò qua gateway, Keycloak, SchoolOps, Core, Flowable và luồng upload/quét tệp; ghi p50/p95, throughput, lỗi, pool wait, queue age và thời gian phục hồi. Giám sát worker heartbeat, command backlog, notification dead-letter, scan backlog, dung lượng database/object và backup gần nhất.

Nghiệm thu: chốt SLO và tỷ lệ lỗi trước khi đo; có report tái chạy được theo image/source và cấu hình máy. Kiểm cả nhiều người chung IP vì gateway hiện giới hạn 300 request/phút theo IP; không tăng giới hạn hàng loạt trước khi đo. Có cảnh báo và runbook truy nguyên một yêu cầu chậm.

## 4. Mở rộng thông báo từ nền đã có

G01 in-app, delivery lease/retry/dead-letter, inbox và redrive có audit đã có trong `notifications.ts`, `notification-http.ts`, `notification-db.ts` và các bài integration. Không nên bắt đầu lại Sprint A theo bảng ngày 14/11.

Bước tiếp theo: cấu hình sự kiện cần nhắc theo vai trò; thêm SMTP tự quản trị nếu người dùng cần, cùng trang vận hành delivery. Email chỉ chứa nội dung tối thiểu và liên kết yêu cầu đăng nhập; phân biệt retry email với đối soát workflow.

Nghiệm thu: không gửi trùng khi worker khởi động lại; thu hồi quyền có hiệu lực trước delivery; delivery lỗi có lịch sử và redrive có lý do/audit.

## 5. Kiểm kê tài sản, bảo trì và thử người dùng

Đã có hồ sơ tài sản, trạng thái, lịch bảo trì, usage impact, SLA và sổ chi phí. Đề xuất nhập tài sản theo dữ liệu kiểm kê được xác nhận, liên kết nhóm báo lỗi với tài sản cụ thể khi đã biết; theo dõi lỗi tái diễn và đề xuất bảo trì từ dữ liệu có đủ chất lượng.

Chạy pilot có phạm vi với người báo, điều phối, kỹ thuật viên và nghiệm thu. Đo thời gian báo lỗi, tỷ lệ chọn sai phòng, số lần phải bổ sung thông tin và khả năng hoàn tất trên điện thoại. Chốt lịch làm việc/SLA và đối chiếu báo cáo với sổ thực tế.

Nghiệm thu: báo cáo không diễn giải dữ liệu chưa biết thành số 0; lịch bảo trì và chi phí có nguồn; người dùng xác nhận luồng phù hợp. PWA/offline và mở thêm gói nghiệp vụ nên làm sau bước này.

## Trước vận hành chính thức

Đóng gói bản phát hành từ commit có review, chạy CI/release gates và diễn tập phục hồi với RPO/RTO đo được. Cấu hình local hiện tại vẫn dùng HTTP loopback/Keycloak development mode; triển khai sử dụng rộng hơn cần cấu hình hạ tầng và tài khoản riêng phù hợp. Bản sao lưu phải có lịch, nơi lưu ngoài host và kiểm tra phục hồi định kỳ.
