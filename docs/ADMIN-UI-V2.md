# Giao diện quản trị riêng

Giao diện mới dựa trên `ADMIN-UI-ARCHITECTURE.md`, mở tại `/admin.html`.
Trang mặc định của entry này là `?view=admin-overview`. Các route khác:

- `admin-operations`: dịch vụ, cảnh báo và ba tab hàng đợi.
- `admin-email`: tìm kiếm, lọc vai trò và chỉnh sửa người nhận trong drawer.
- `admin-packs`: phiên bản đang dùng, phiên bản đã nạp, xác nhận kích hoạt và lịch sử.
- `admin-catalog`: tái sử dụng Campus, tầng, phòng và thiết bị.
- `admin-accounts`: tạo tài khoản, gán vai trò/tổ và khóa/mở qua Core;
  xem giới hạn phụ thuộc Core chưa được đưa lên tại [ACCOUNT-ADMIN](ACCOUNT-ADMIN.md).

## Giữ nguyên giao diện cũ

Entry `/` và các route `?view=operations`, `?view=packs`, `?view=campus` được giữ nguyên.
Không thay đổi `main.tsx`, `Operations.tsx`, `Packs.tsx`, `Campus.tsx`,
`workspace-state.ts`, `operations.css` hoặc `operations-dashboard.css`.
Sidebar mới có liên kết **Giao diện admin cũ** dẫn về `/?view=packs`.
Không chuyển mặc định của entry cũ sang giao diện mới để giữ phương án dự phòng.

Bản sao các file này và SHA-256 tại `.local/admin-ui-backup-20261121/`.
Kiểm tra browser đối chiếu SHA-256 nếu bản sao có trên máy.

Hai thay đổi hạ tầng dùng chung:

- Vite build thêm `admin.html` cùng `index.html`, xuất CSS admin riêng.
- Kiểu scope của cơ chế bảo vệ dữ liệu chưa lưu chấp nhận route `admin-*`.
  Cách xử lý các route cũ không thay đổi.

## Dữ liệu và quyền

Các trang vận hành/email/gói/danh mục dùng API và quyền backend hiện có.
Trang tài khoản bổ sung API `/api/admin/accounts`; quyền được kiểm tra tại cả
SchoolOps và Core theo [ACCOUNT-ADMIN](ACCOUNT-ADMIN.md).
Entry mới dùng cùng Keycloak và HTTP client.
Tài khoản không có role admin không mount bất kỳ API quản trị nào.
Khi nhận từ chối quyền đã xác minh, toàn bộ workspace bị unmount để bỏ dữ liệu cũ.
Tổng quan dùng API operations, packs và email contacts; không đọc hồ sơ G01/G03.
URL admin chỉ giữ tên view, không giữ case hoặc thông tin người nhận.

Email gửi revision hiện tại; lỗi 409 khóa nút lưu đến khi tải lại.
Đổi trang, Back, tải lại dữ liệu hoặc đóng drawer khi chưa lưu đều có xác nhận.
Drawer dùng modal dialog của trình duyệt để giữ focus và hỗ trợ Escape.
Thông báo sau khi lưu cho biết người thực hiện, thời gian, revision.
Nhật ký bền vững tiếp tục do API hiện có ghi; UI không tạo lịch sử giả lập.

Kích hoạt gói cần xác nhận riêng. Lịch sử hiển thị các sự kiện API trả về;
API hiện chưa trả tên người thực hiện trong các sự kiện cũ.
Cấu hình tiếp nhận G01 dùng `FacilitySettings` hiện có.

## Kiểm tra

```powershell
pnpm --filter @sirocco/web typecheck
pnpm --filter @sirocco/web test
pnpm --filter @sirocco/web build
node apps/web/test/admin-workspace.browser.mjs
node apps/web/test/admin-live.browser.mjs
```

Browser test dùng API fixture, kiểm tra hành vi email, xung đột revision,
xác nhận kích hoạt, quyền bị thu hồi, Back và cả năm trang ở 360 px.
Ảnh và báo cáo lưu tại `test-results/admin-ui/`.
Kiểm tra live chỉ đọc dữ liệu trên bản triển khai local ở chế độ reference,
đăng nhập tài khoản admin/reporter bằng cấu hình local và xác nhận UI cũ còn hoạt động.
