# Quản lý tài khoản qua Sirocco Core

Mở `/admin.html?view=admin-accounts` bằng tài khoản có quyền admin ở cả SchoolOps và Core.
UI admin cũ được giữ nguyên.

## Sử dụng

1. Chọn **Tạo tài khoản**; nhập tên đăng nhập, họ tên, email và mật khẩu ban đầu (ít nhất 12 ký tự).
2. Chọn vai trò. Điều phối viên / kỹ thuật viên cần ít nhất một tổ phụ trách.
3. Nhập lý do cấp quyền và xác nhận.
4. Người dùng đăng nhập bằng Keycloak của Core và bắt buộc đổi mật khẩu lần đầu.
5. Dùng **Phân quyền** để thay đổi vai trò, tổ, hoặc khóa / mở tài khoản được tạo trong luồng này.

Mọi thay đổi có lịch sử người thực hiện, thời gian, lý do và phiên bản Core.
Không tự bật email consent, không đánh dấu email đã xác minh và không tạo ACL G03.
Quyền G01/G03 tiếp tục chịu chính sách từng hồ sơ và kiểm tra nghiệm thu độc lập.

Tài khoản cũ hiển thị riêng và tiếp tục được giữ nguyên. Luồng này không tự ghép
danh tính có sẵn chỉ vì trùng tên đăng nhập, không thay credential của tài khoản cũ.
Việc tiếp nhận tài khoản cũ vào luồng quản lý cần một quy trình liên kết riêng.

## Liên kết và xác thực

```text
Browser → JWT Core/Keycloak → SchoolOps kiểm tra admin membership
        → Core kiểm tra JWT issuer/audience + admin membership + connector identity.manage
        → tạo / cập nhật danh tính Keycloak trong trạng thái khóa
        → cập nhật membership Core và giữ vai trò nền tảng tách riêng
        → cập nhật membership + issuer binding + tổ ở SchoolOps trong trạng thái khóa
        → Core xác nhận hoàn tất
        → SchoolOps mở tài khoản nếu yêu cầu cho phép
```

Core sở hữu service account Keycloak. SchoolOps không nhận mật khẩu quản trị Keycloak,
client secret của dịch vụ identity hoặc quyền gọi Keycloak Admin REST trực tiếp.
Core API quản lý danh tính nằm ngoài SDK workflow v2 để không thay đổi contract SDK hiện có.
API này vẫn yêu cầu connector đang hoạt động, có scope `identity.manage` và JWT admin đã xác minh.

SchoolOps cấp bảy vai trò nghiệp vụ gồm reporter, coordinator, technician, approver,
admin, safety_reporter và safety_officer. Core lưu các vai trò này để đối soát.
Quyền quản trị Core do operator cấp riêng. Người đang đăng nhập không thể tự đổi
vai trò hoặc khóa tài khoản của mình.

Khi tài khoản có quyền `admin` SchoolOps nhưng thiếu hoặc bị thu hồi quyền quản trị Core,
SchoolOps trả đúng HTTP `403` với mã `IDENTITY_ADMIN_REQUIRED` (hoặc `CORE_MEMBERSHIP_REQUIRED`
nếu membership Core bị khóa). Lỗi này chỉ giới hạn trong mục **Tài khoản & phân quyền**,
xóa ngay danh sách tài khoản đã tải trước đó và không đóng phiên quản trị SchoolOps.
HTTP `503` chỉ dùng cho lỗi cấu hình hoặc gián đoạn kết nối giữa hai dịch vụ
(`CONNECTOR_SCOPE_DENIED`, `INVALID_CONNECTOR`, `IDENTITY_NOT_CONFIGURED`,
`ACCOUNT_CORE_AUTH_MISMATCH`, `ACCOUNT_CORE_UNAVAILABLE`). Nếu Core từ chối trước khi có
thay đổi danh tính, SchoolOps hoàn tác trạng thái khóa tạm và không để lại yêu cầu `pending`.

SchoolOps kiểm tra quản trị viên hoạt động cuối cùng trước thu hồi.

Mỗi yêu cầu có UUID và intent bền vững; bản ghi không chứa mật khẩu.
Yêu cầu thử lại dùng intent cũ, kiểm tra marker danh tính do Core tạo, không tạo user trùng.
Nếu mất phản hồi sau khi Core đã mở user, SchoolOps vẫn giữ membership khóa đến khi xác nhận lại.
Trong lúc đồng bộ, tài khoản cũ bị khóa ở membership SchoolOps trước khi gửi thay đổi sang Core.
Role của JWT cũ không thay thế kiểm tra membership trong từng request.

## Cấu hình triển khai

Tại checkout Core, người vận hành chạy một lần:

```powershell
node scripts/configure-identity-admin.mjs
```

Script dùng thông tin operator local để tạo service account `sirocco-account-manager`,
chỉ bật client credentials, cấp quyền quản lý user trong realm `sirocco`,
khai báo hai thuộc tính marker chỉ admin được sửa, và lưu secret trong `.env` Core (bị Git ignore).
Không in credential. Runtime không sử dụng bootstrap/master administrator password.
Core API cần các biến `IDENTITY_ADMIN_URL`, `IDENTITY_ADMIN_CLIENT_ID`, `IDENTITY_ADMIN_CLIENT_SECRET`.

Cấp quyền cho connector đang hoạt động bằng lệnh sau. Các scope workflow, kho tệp, quét và records đang có được giữ nguyên.

```powershell
node scripts/register-core-link.mjs --grant identity.manage
```

Với bản demo mới, `pnpm siu:setup` tự chuẩn bị service account và cấp scope cho connector của môi trường đó.

Build và triển khai Core API/worker trước, sau đó SchoolOps API/worker/web.
Migrations bổ sung bảng `core_managed_accounts`, `core_account_events`,
`account_provisioning`, `managed_accounts`; không thay đổi hoặc xóa membership cũ.
Nếu chưa cấu hình Core hoặc thiếu scope, UI báo lỗi và không tạo tài khoản chỉ ở local.

## Kiểm tra

```powershell
# Core
pnpm build
pnpm test
# SchoolOps (có checkout Core đã build ở ../sirocco-core)
pnpm --filter @sirocco/api build
pnpm --filter @sirocco/web typecheck
pnpm --filter @sirocco/web test
node scripts/test-accounts.mjs
node apps/web/test/admin-workspace.browser.mjs
# Deployment reference: tạo tài khoản kiểm thử và giữ khóa sau xác minh
node apps/web/test/account-admin-live.browser.mjs
```

Kiểm thử PostgreSQL riêng bao gồm JWT sai issuer, thiếu quyền, scope bị thu hồi,
username trùng, team bắt buộc, phiên bản cũ, idempotency, phục hồi sau lỗi mạng,
cách ly application và chặn JWT cũ sau khi khóa membership. Provider tests kiểm tra
credential tạm thời, marker và lỗi không lộ secret.

Kiểm thử trên deployment reference tạo một tài khoản có tiền tố `account-check-`,
xác nhận đổi mật khẩu, đăng nhập, đổi role và khóa tài khoản. Tài khoản kiểm thử
được giữ khóa để bảo toàn nhật ký; không dùng làm tài khoản thật.
