# Lưu bản nghiệm thu G01 tại Sirocco Core

Trong hồ sơ sửa chữa đã nghiệm thu và đồng bộ, người đã phê duyệt có thể chọn **Lưu bản nghiệm thu**. Sau đó, người có quyền xem hồ sơ có thể chọn **Đọc từ Core**. SchoolOps đối chiếu phiên bản Core với sự kiện nghiệm thu đã hoàn tất trước khi hiển thị.

Mỗi hồ sơ có một bản ghi riêng theo UUID. Bản ghi chứa mã lệnh và lần sửa hồ sơ khi nghiệm thu, thời điểm SchoolOps ghi nhận cùng hai xác nhận chức năng và bàn giao. Nội dung bàn giao, ghi chú, danh tính người thao tác và tệp chứng cứ nằm trong nghiệp vụ SchoolOps. Có thể tải gói hồ sơ đầy đủ qua tính năng xuất hiện có.

## Bật trên bản kết nối Core

1. Dùng Core hỗ trợ structured records qua hợp đồng 2.0. Cấp tạm `records.schema` cho client SchoolOps bên cạnh các quyền nghiệp vụ hiện tại và `records.read,records.write`.
2. Trong môi trường quản trị, đặt `CORE_API_URL` trỏ tới `/api/core/connector`, `CORE_CONNECTOR_TOKEN` của chính client SchoolOps, và `CORE_CONNECTOR_CLIENT_ID` nếu dùng mã khác `schoolops`. Chạy `pnpm demo:core:approval-schema` rồi rút `records.schema`.
3. Bật `SIROCCO_G01_RECORDS=true` khi chạy `pnpm demo:up:connected`. Giữ `CORE_CONTRACT_VERSION=2.0` và cùng mã client trong cấu hình kết nối.

Lưu bản nghiệm thu là thao tác riêng sau khi đóng hồ sơ. Nếu mất phản hồi khi lưu, người nghiệm thu có thể đọc kiểm tra hoặc gửi lại cùng quyết định. Core dùng cùng mã thao tác và điều kiện tạo mới để trả phiên bản đã ghi. Nếu lần đọc từ Core thất bại, trang báo trạng thái lỗi và người có quyền vẫn có thể xem hồ sơ SchoolOps.
