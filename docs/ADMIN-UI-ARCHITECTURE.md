# Kiến trúc UI Quản trị SchoolOps

Tài liệu này mô tả một kiến trúc giao diện mới dành riêng cho vai trò `admin`, dựa trên cấu trúc và nguyên tắc UI hiện có của SchoolOps. Thiết kế giữ nguyên quyền dữ liệu: admin quản trị vận hành, gói nghiệp vụ, danh mục và email, nhưng không được xem nội dung hồ sơ G01/G03 chỉ vì là admin.

## 1. Mục tiêu

Giao diện admin cần đạt các mục tiêu sau:

- Giảm số lần chuyển trang để xem tình trạng hệ thống, cấu hình email và gói nghiệp vụ.
- Dùng ngôn ngữ vận hành ngắn gọn, tránh hiển thị dữ liệu kỹ thuật khi không cần.
- Cho phép nhận biết cảnh báo trước khi xem chi tiết.
- Giữ trạng thái lỗi, tải lại, thay đổi chưa lưu và xung đột phiên bản rõ ràng.
- Tách giao diện admin khỏi workspace hồ sơ, nhưng vẫn dùng chung design system SIU.
- Bảo toàn responsive trên desktop, tablet và điện thoại.

## 2. Nguyên tắc thay đổi

1. Không tái sử dụng `main.tsx` thành một bộ điều hướng admin mở rộng vô hạn.
2. Dùng route rõ ràng cho từng khu vực admin.
3. Dùng container/panel/component theo trách nhiệm thay vì đặt logic API trực tiếp trong trang lớn.
4. Dữ liệu nhạy cảm không xuất hiện trong địa chỉ, URL hoặc lịch sử trình duyệt.
5. Mọi API admin vẫn phải kiểm tra role `admin` ở backend.
6. Admin không mặc định nhận quyền đọc G01/G03.
7. Các thay đổi có dữ liệu khả dụng cần optimistic revision hoặc xác nhận xung đột.
8. Phân loại dữ liệu theo mức độ cần hành động, không lẫn giữa dashboard và bảng kỹ thuật.

## 3. Cấu trúc hiện tại cần giữ lại

SchoolOps hiện đang dùng một workspace chung:

```text
App shell
├── Sidebar
│   ├── Identity cơ sở
│   ├── Giám sát vận hành
│   ├── Sự cố cơ sở vật chất
│   ├── Cơ sở và thiết bị
│   ├── Gói nghiệp vụ
│   └── Công cụ kiểm tra
├── Topbar
│   ├── Tiêu đề workspace
│   └── Tài khoản vai trò
└── Nội dung
    ├── Operations
    ├── Campus
    ├── Packs
    ├── CaseWorkspace
    └── Foundation
```

Các module admin hiện được nối ở:

- `apps/web/src/main.tsx`
- `apps/web/src/Operations.tsx`
- `apps/web/src/Packs.tsx`
- `apps/web/src/operations-dashboard.css`
- `apps/web/src/operations.css`
- `apps/web/src/workspace-state.ts`

Vai trò admin hiện chỉ tự động vào `packs` khi không có route cụ thể. Đây là hướng mặc định tốt, nhưng không đại diện đủ cho vai trò vận hành của admin.

## 4. Kiến trúc thông tin đề xuất

Admin nên có một shell riêng, với cấu trúc điều hướng dựa trên nhiệm vụ:

```text
Quản trị SchoolOps
├── Tổng quan
├── Vận hành
│   ├── Tình trạng dịch vụ
│   ├── Hàng đợi quy trình
│   ├── Hàng đợi quét tệp
│   └── Hàng đợi thông báo
├── Người nhận email
│   ├── Người báo
│   └── Kỹ thuật viên
├── Gói nghiệp vụ
│   ├── Phiên bản đang kích hoạt
│   ├── Phiên bản đã nạp
│   └── Lịch sử kiểm tra
└── Cơ sở và danh mục
    ├── Campus
    ├── Tầng
    └── Phòng
```

Tên route đề xuất:

```text
?view=admin-overview
?view=admin-operations
?view=admin-email
?view=admin-packs
?view=admin-catalog
```

Không thêm thông tin hồ sơ G01/G03 vào route hoặc URL admin trừ khi admin đã có role nghiệp vụ riêng.

## 5. Điều hướng và shell

### 5.1. Sidebar

Sidebar desktop nên chứa:

- Logo và tên cơ sở.
- Nhóm "Quản trị".
- Bốn mục chính:
  - Tổng quan.
  - Vận hành.
  - Email.
  - Gói nghiệp vụ.
- Mục "Cơ sở & danh mục".
- Tài khoản admin ở dưới cùng.

Mục `Cơ sở & danh mục` có thể điều hướng sang `Campus` hiện có thay vì xây lại danh mục trong component operations.

### 5.2. Topbar

Topbar dành cho admin gồm:

- Breadcrumb: `Quản trị / Tên khu vực`.
- Badge trạng thái tổng thể:
  - `Ổn định`.
  - `Cần chú ý`.
  - `Không phản hồi`.
- Nút làm mới dữ liệu.
- Avatar và tên vai trò `Quản trị kỹ thuật`.

### 5.3. Di động

Trên màn hình nhỏ:

- Sidebar chuyển thành nút `Không gian làm việc`.
- Điều hướng hiển thị dưới dạng danh sách trong luồng dọc.
- Không dùng bảng nhiều cột; chuyển sang thẻ dữ liệu.
- Nút thao tác chính luôn nằm trong khu vực nhận biết cao.
- Viewport tối thiểu cần hỗ trợ: 360 px.

## 6. Phân cấp trang

### 6.1. Tổng quan

Tổng quan là trang hợp nhất tình trạng nhưng không thay thế trang vận hành chi tiết.

Khu vực gồm:

1. `Tình trạng dịch vụ`
2. `Cảnh báo cần xử lý`
3. `Hàng đợi`
4. `Cấu hình email`
5. `Phiên bản gói đang kích hoạt`

Wireframe:

```text
┌────────────────────────────────────────────────────────────┐
│ Quản trị / Tổng quan              [Đang ổn định] [Làm mới] │
├──────────────┬──────────────┬──────────────┬──────────────┤
│ Worker       │ Database     │ Quét tệp     │ Thông báo    │
│ 12 giây trước│ 15.2 MiB     │ 0 chờ lâu    │ 2 retry_wait │
├──────────────┴──────────────┴──────────────┴──────────────┤
│ Cảnh báo                                                   │
│ Không phát hiện cảnh báo.                                  │
├──────────────────────────────┬─────────────────────────────┤
│ Hàng đợi                     │ Gói đang kích hoạt         │
│ Quy trình       3            │ G01 · 4.0.0                │
│ Quét tệp        1            │ G03 · 3.0.0                │
│ Thông báo       2            │                            │
├──────────────────────────────┴─────────────────────────────┤
│ Email: 5 người báo, 4 kỹ thuật viên đã cấu hình             │
└────────────────────────────────────────────────────────────┘
```

Số liệu tổng quan phải lấy từ API status hiện có; không gọi từng bảng nghiệp vụ G01/G03 để tạo phép đếm riêng.

### 6.2. Vận hành

Trang vận hành tiếp nối đúng nội dung `Operations.status` hiện có:

- Cập nhật lần cuối.
- Worker heartbeat.
- Database, query time và connection pool.
- SMTP enabled/disabled.
- Cảnh báo.
- Bảng quy trình.
- Bảng quét tệp.
- Bảng thông báo.

Thay bảng trộn thành ba thẻ/tab:

```text
[Quy trình] [Quét tệp] [Thông báo]
```

Mỗi tab có:

- Tổng dòng theo trạng thái.
- Chờ lâu nhất.
- Biểu thị trạng thái.
- Nút mở phần đối soát nếu có đếm dead-letter hoặc blocked.

Không hiển thị nội dung case, tiêu đề, mô tả hoặc bằng chứng trong trang vận hành.

### 6.3. Người nhận email

Trang email thay dropdown đơn thành hai vùng:

```text
Người báo
┌──────────────────────────────────────────────┐
│ Tên          Vai trò    Email       Đồng ý  │
│ Nguyên       Người báo  ********      Có     │
└──────────────────────────────────────────────┘

Kỹ thuật viên
┌──────────────────────────────────────────────┐
│ Tên          Vai trò    Email       Đồng ý  │
│ Minh         Kỹ thuật  ********      Có     │
└──────────────────────────────────────────────┘
```

Tương tác đề xuất:

1. Chọn người nhận bằng hàng trong bảng.
2. Mở drawer/panel bên phải.
3. Hiển thị tên, vai trò, email và checkbox consent.
4. Dùng revision hiện tại để phát hiện conflict.
5. Lưu bằng nút chính.
6. Hiển thị audit ở dưới sau khi lưu thành công.

Phân vai trò bằng badge thay vì suy ra chỉ theo tên.

### 6.4. Gói nghiệp vụ

Trang gói hiện có nên chia thành:

- Phiên bản đang kích hoạt.
- Phiên bản đã nạp.
- Lịch sử kiểm tra.
- Cấu hình tiếp nhận G01 nếu đang bật.

Kết quả kiểm tra gói được hiển thị theo hai mức:

- Tóm tắt: đã nạp, đã kích hoạt, kiểm tra chưa đạt.
- Chi tiết kỹ thuật: checksum, definition ID và danh sách lỗi.

Không tự kích hoạt gói mà không có xác nhận. Sau thao tác kích hoạt, hiển thị người thực hiện, thời gian và kết quả trong lịch sử.

### 6.5. Cơ sở và danh mục

Tái sử dụng `Campus` thay vì tạo một module trùng:

- Cấm hiển thị tài sản demo trong luồng tạo hồ sơ Reporter.
- Admin chỉ quản trị danh mục qua quy trình có audit.
- QR room phải dẫn sang đúng `roomId` đã catalog.
- UI admin phải phân biệt:
  - Phòng nguồn thật.
  - Phòng demo/lịch sử.

## 7. Component hierarchy

Kiến trúc React đề xuất:

```text
AdminWorkspace
├── AdminShell
│   ├── AdminSidebar
│   ├── AdminTopbar
│   └── AdminPageSurface
├── AdminOverview
│   ├── ServiceHealthCard
│   ├── AlertPanel
│   ├── QueueSummary
│   └── ActivePackSummary
├── OperationsDashboard
│   ├── OperationsFacts
│   ├── AlertList
│   └── QueueTabs
│       ├── QueueTable
│       └── QueueEmptyState
├── EmailContacts
│   ├── RoleFilter
│   ├── ContactTable
│   └── ContactEditorDrawer
└── PackAdministration
    ├── ActivePackList
    ├── InstalledPackList
    ├── PackEventTimeline
    └── FacilitySettings
```

Các component dùng chung:

- `StatusBadge`.
- `MetricCard`.
- `DataTable`.
- `ResponsiveList`.
- `EmptyState`.
- `ErrorState`.
- `UnsavedPrompt`.
- `RefreshButton`.
- `RoleBadge`.
- `TechnicalDetails`.

Các component hiện có có thể được tái sử dụng:

- `RefreshButton` từ `ActionFeedback.tsx`.
- `ModuleEmblem` và `RoleAvatar` từ `VisualIdentity.tsx`.
- `useUnsavedChanges` từ `unsaved.ts`.
- `isVerifiedAccessDenial` từ `http.ts`.

## 8. State và data flow

### 8.1. Operations

```text
Mount AdminOperations
  → GET /api/operations/status
  → set status
  → auto refresh 15 giây
  → visibilityState visible mới refresh
```

Khi gặp access denial:

- Xóa dữ liệu status/contacts.
- Hiển thị thông báo quyền.
- Không giữ dữ liệu cũ trong state.

### 8.2. Email contact

```text
Mount EmailContacts
  → GET /api/operations/email-contacts
  → chọn contact
  → edit email / optedIn
  → PUT /api/operations/email-contacts/:id
  → optimistic revision check ở backend
  → cập nhật revision hoặc hiển thị 409 stale
```

Khi người dùng đổi lựa chọn:

- Khi đổi người nhận và dirty = true, hỏi xác nhận.
- Khi tải lại, kiểm tra dirty và hỏi xác nhận nếu có thay đổi chưa lưu.
- Khi rời trang, dùng `useUnsavedChanges`.

### 8.3. Pack

```text
Mount PackAdministration
  → GET /api/packs
  → lọc g01/g03
  → hiển thị active/installed/events
  → thao tác kích hoạt phải có xác nhận
```

## 9. Route và quyền

Admin route mặc định được thay đổi thành:

```text
admin + no view → admin-overview
```

Không xóa default hiện có; đây là thay đổi sau khi UI mới được tích hợp.

`defaultView` nên được mở rộng:

```ts
if (roles.includes("admin")) return "admin-overview";
```

Luồng render admin nên lấy:

```text
admin-overview
admin-operations
admin-email
admin-packs
admin-catalog
```

Tất cả route admin vẫn kiểm tra role ở backend:

- `/api/operations/status`
- `/api/operations/email-contacts`
- `/api/packs`
- Các API quản trị danh mục liên quan

## 10. Design system

### 10.1. Màu

Dùng lại biến SIU hiện có:

```css
--ops-brand: #831b39;
--ops-brand-deep: #651329;
--ops-brand-wash: #f7eaf0;
--ops-ink: #22242c;
--ops-muted: #525968;
--ops-line: #dcd9df;
--ops-paper: #fff;
--ops-recess: #f8f7f9;
```

Phân biệt trạng thái bằng cả màu và chữ:

- `Ổn định`: xanh đậm + chữ.
- `Cần chú ý`: vàng/cam + chữ.
- `Nguy hiểm`: đỏ + chữ.
- `Tắt`: xám + chữ.

Không dùng màu làm thông tin duy nhất.

### 10.2. Khoảng cách

```css
--ops-space-2: 0.6rem;
--ops-space-3: 1rem;
--ops-space-4: 1.25rem;
--ops-control: 2.75rem;
--ops-icon-size: 16px;
--surface-radius: 16px;
--control-radius: 9px;
```

### 10.3. Mật độ

- Desktop: card 12–16 px, panel 20–24 px.
- Mobile: card 12–16 px, không dùng padding thừa.
- Bảng kỹ thuật có thể cuộn ngang, nhưng card email không được tràn.

## 11. Trạng thái bắt buộc

Mỗi màn hình admin cần đủ năm trạng thái:

- Loading.
- Empty.
- Error.
- Stale/permission denied.
- Success.

Ví dụ:

| Trạng thái | Hành vi |
| --- | --- |
| Loading | Hiển thị skeleton hoặc trạng thái tải trong khu vực nội dung |
| Empty | Nêu dữ liệu đang không có, không hiển thị bảng trống |
| Error | Hiển thị thông báo + nút thử lại |
| Permission denied | Xóa dữ liệu cũ và báo thiếu quyền |
| Success | Cập nhật thông tin, thông báo ngắn và cập nhật thời gian |

## 12. Accessibility

- Đặt heading theo thứ bậc `h1`, `h2`, `h3`.
- Dùng `aria-current="page"` cho mục điều hướng đang chọn.
- Dùng `role="alert"` cho lỗi và `role="status"` cho thông báo thành công.
- Focus về heading sau khi đổi workspace.
- Drawer email hỗ trợ đóng bằng Escape.
- Không trùng focus giữa drawer và trang nền.
- Trạng thái quét/quy trình có cả chữ và màu.
- Contrast tối thiểu phải đạt WCAG 2.1 AA.

## 13. Ranh giới bảo mật

Giao diện admin không được thêm các hành động sau:

- Admin tự động đọc G01/G03.
- Admin xem token, password hoặc secret SMTP.
- Admin xem tiêu đề/mô tả hồ sơ trong dashboard vận hành.
- Admin tải bằng chứng hồ sơ chỉ nhờ role admin.
- Email hiển thị raw secret hoặc credential.
- Bypass optimistic revision khi cập nhật email.

Email contacts vẫn cần:

- Địa chỉ đã xác nhận.
- Consent đã thu hồi/revoke.
- Kiểm tra role khi gửi.
- Kiểm tra membership active.
- Kiểm tra ACL của hồ sơ.

## 14. Kế hoạch triển khai đề xuất

### Giai đoạn 1: Cấu trúc

- Thêm các view admin vào `workspace-state.ts`.
- Cập nhật `defaultView`.
- Tách logic admin khỏi `main.tsx`.
- Tạo `AdminShell`.

### Giai đoạn 2: Tổng quan

- Tạo `AdminOverview`.
- Thêm metric cards và alert panel.
- Tránh sửa API status hiện tại.

### Giai đoạn 3: Vận hành

- Tách `OperationsStatus` khỏi `OperationsEmailContacts`.
- Thêm queue tabs.
- Chuyển bảng desktop sang responsive cards.

### Giai đoạn 4: Email

- Tách `ContactTable` và `ContactEditorDrawer`.
- Bổ sung role filter.
- Giữ optimistic revision và dirty-state hiện có.

### Giai đoạn 5: Gói và danh mục

- Tách phần gói và cấu hình vào module riêng.
- Giữ `Packs` hiện có làm implementation cơ sở.
- Tái sử dụng `Campus`.

### Giai đoạn 6: Kiểm thử

- Unit test cho route và defaultView.
- Component test cho dirty state, stale revision và denied access.
- Browser test 360 px.
- Browser test đầy đủ luồng admin.
- Rerun typecheck/build/test sau khi thay đổi.

## 15. Tiêu chí hoàn tất

Bản UI admin mới được xem là hoàn tất khi:

- Admin có trang tổng quan rõ ràng thay vì mặc định nhảy thẳng vào gói.
- Không cần cuộn dài để phân biệt vận hành, email và gói.
- Lỗi, loading, empty và permission đều được thể hiện rõ.
- Dữ liệu thay đổi chưa lưu không bị mất âm thầm.
- Revision conflict được giữ nguyên cơ chế backend.
- Mobile không tràn ngang ở 360 px.
- Không xuất hiện quyền đọc G01/G03 ngoài phạm vi role được cấp.
- Admin route hoạt động bằng URL và nút Back của trình duyệt.
