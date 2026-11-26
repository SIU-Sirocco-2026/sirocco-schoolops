# Luồng tạo tài khoản và phân quyền SchoolOps

> Bản ghi hiện trạng trước khi bổ sung UI quản lý tài khoản. Luồng mới trên nhánh
> phát triển được mô tả tại [ACCOUNT-ADMIN](ACCOUNT-ADMIN.md), đang chờ phần Core
> được leader Core xem xét. Các kết luận “chưa có UI/API” bên dưới mô tả thời điểm
> khảo sát, không thay thế mô tả triển khai mới.

Tài liệu này mô tả người hoặc hệ thống nào được phép cấp quyền cho tài khoản mới và quy trình an toàn để triển khai.

## 1. Kết luận kiểm tra

Hiện tại **không có luồng tạo tài khoản hoặc phân quyền trong giao diện SchoolOps**.

Không tìm thấy API hoặc màn hình cho:

- tạo user mới;
- thêm role cho user;
- vô hiệu hóa membership;
- tạo mapping giữa Keycloak subject và membership SchoolOps;
- cấp team/ACL G01/G03.

Vai trò `admin` trong application **không tự đồng nghĩa với quyền tạo hoặc phân quyền tài khoản**. Vai trò này hiện được dùng để:

- quản trị gói nghiệp vụ;
- xem dashboard vận hành;
- quản trị email contacts;
- chỉnh danh mục/cơ sở trong các API đã cho phép.

Vai trò application `admin` không được đọc G01/G03 theo chính sách hiện hành.

### Người có quyền thực tế

Trong demo/local:

- người có mật khẩu `KEYCLOAK_ADMIN_PASSWORD` có thể truy cập Keycloak master realm và tạo user/gán realm role;
- người có quyền truy cập database SchoolOps có thể tạo hoặc cập nhật `memberships`;
- người có quyền chạy script/deployment và truy cập container có thể chạy script đồng bộ.

Trong bối cảnh production, người vận hành được cấp tài khoản Keycloak Realm Admin/Identity Administrator và vai trò DB operator mới nên thực hiện hai hành động nêu trên.

Không nên cấp quyền này cho người chỉ cần sử dụng G01/G03.

## 2. Hai lớp phân quyền bắt buộc

SchoolOps xác thực hai lớp độc lập:

### Lớp 1: Identity

Keycloak xác thực tài khoản và trả access token.

Realm hiện dùng:

```text
realm: sirocco
client: schoolops-web
```

Các realm role hiện được hệ thống hiểu gồm:

```text
reporter
coordinator
technician
approver
admin
environment_officer
environment_ingestor
safety_reporter
safety_officer
```

Không chỉ gán role trong Keycloak vì API SchoolOps không tin realm role độc lập.

### Lớp 2: Application membership

API SchoolOps đọc membership từ PostgreSQL bằng `subject_id` của token.

Luồng xác thực:

```text
Access token
  → lấy subject (sub)
  → tìm memberships.subject_id
  → hoặc tìm identity_bindings(subject_id, issuer)
  → kiểm tra enabled
  → lấy roles trong memberships
  → kiểm tra ACL nghiệp vụ
```

Nếu không tìm thấy membership hoặc `enabled=false`, API trả `403 MEMBERSHIP_DISABLED`.

Các bảng liên quan:

```text
memberships
identity_bindings
team_members
```

Thay đổi trong Keycloak có thể làm người dùng không đăng nhập được hoặc không thấy role ứng dụng nếu chưa đồng bộ `memberships`.

## 3. Vai trò sẵn có

| Vai trò | Dùng cho |
| --- | --- |
| `reporter` | Báo G01 và theo dõi hồ sơ của mình |
| `coordinator` | Tiếp nhận, trả bổ sung và giao G01 |
| `technician` | Nhận xử lý G01 và nộp bằng chứng |
| `approver` | Nghiệm thu/đóng G01 |
| `admin` | Gói, vận hành, email, danh mục được cấp quyền |
| `safety_reporter` | Báo G03 trong phạm vi được cấp |
| `safety_officer` | Tiếp nhận, xử lý và audit G03 |
| `environment_officer` | Vai trò môi trường cũ/ngoài luồng chính |
| `environment_ingestor` | Vai trò ingest môi trường cũ/ngoài luồng chính |

Một người có thể có nhiều role, nhưng không nên gộp role để bỏ qua phân tách trách nhiệm.

Lưu ý:

- `admin` không có quyền G01/G03 mặc định.
- `approver` không được tự nghiệm thu công việc do chính mình xử lý.
- `technician` và `coordinator` cần team hoặc ACL phù hợp ngoài việc có role.
- G03 còn phụ thuộc `restricted_case_notes`/ACL và quan hệ case.

## 4. Quy tắc cấp tài khoản

Mỗi tài khoản mới cần xác nhận:

1. Danh tính người nhận đã được xác minh.
2. Role nghiệp vụ đã được phê duyệt.
3. Tên hiển thị và username rõ ràng.
4. Email đã xác nhận nếu dùng thông báo email.
5. Không dùng mật khẩu chung.
6. Không gán `admin` trừ khi người đó phụ trách vận hành.
7. Nếu là `technician`, cần team membership.
8. Nếu là G03, cần access grant/ACL theo từng hồ sơ.
9. Thời hạn sử dụng và người phê duyệt đã được ghi.

Không cấp role qua request HTTP hoặc token do người dùng gửi.

## 5. Quy trình demo/local

### Bước 1: Kiểm tra dịch vụ

```powershell
cd D:\PMNM\sirocco-schoolops
pnpm siu:status
```

Identity mặc định: `http://localhost:18917`.

### Bước 2: Đăng nhập Keycloak Console

1. Mở `http://localhost:18917/admin/master/console/`.
2. Đăng nhập bằng tài khoản bootstrap `admin` và `KEYCLOAK_ADMIN_PASSWORD`.
3. Chuyển sang realm `sirocco`.

`KEYCLOAK_ADMIN_PASSWORD` nằm trong `.env` của Core hoặc giá trị bí mật của deployment. Không đăng secret vào issue, PR, chat hoặc tài liệu.

### Bước 3: Tạo realm user

Trong **Users → Add user**:

1. Nhập username.
2. Nhập tên hiển thị và email.
3. Bật `Enabled`.
4. Bật `Email verified` nếu địa chỉ đã xác nhận.
5. Lưu user.
6. Trong **Credentials**, đặt mật khẩu ban đầu.
7. Chọn temporary password phù hợp quy trình bảo mật.

Lưu lại UUID `subject_id` của user.

### Bước 4: Gán realm role

Trong **Role mapping**, gán đúng một role hoặc nhiều role đã được phê duyệt.

Ví dụ:

```text
reporter
coordinator
technician
approver
admin
```

Không gán role Keycloak chưa có trong danh sách application.

### Bước 5: Tạo application membership

Chạy SQL bằng tài khoản có quyền vận hành database. Thay UUID và dữ liệu bằng thông tin thật đã phê duyệt.

```sql
INSERT INTO memberships (
  subject_id,
  username,
  display_name,
  roles,
  enabled
) VALUES (
  '<UUID-KEYCLOAK-SUBJECT>',
  '<USERNAME>',
  '<TEN_HIEN_THI>',
  ARRAY['<ROLE>']::text[],
  true
) ON CONFLICT (subject_id) DO UPDATE
SET
  username = excluded.username,
  display_name = excluded.display_name,
  roles = excluded.roles,
  enabled = excluded.enabled;
```

Trong local deployment có thể dùng script/container:

```powershell
docker compose exec -T api node --input-type=module
```

Sau đó script Node phải nhập cùng `subject_id`, username, display name và role, rồi đóng connection PostgreSQL.

### Bước 6: Tạo identity binding nếu account không dùng subject trực tiếp

Trường hợp `subject_id` trùng UUID trong Keycloak và SchoolOps, membership trực tiếp hoạt động.

Nếu deployment dùng issuer/identity mapping riêng, tạo binding:

```sql
INSERT INTO identity_bindings (
  subject_id,
  issuer,
  member_id
) VALUES (
  '<UUID-SUBJECT-TU-TOKEN>',
  '<OIDC-ISSUER>',
  '<UUID-MEMBERSHIP-SCHOOLOPS>'
) ON CONFLICT (issuer, subject_id) DO UPDATE
SET member_id = excluded.member_id;
```

Không tạo binding nếu chưa xác nhận issuer; issuer sai làm mapping không tìm thấy tài khoản.

### Bước 7: Gán team cho technician/coordinator

Nếu người mới là technician, gán team của G01 trong API quản trị routing hoặc database:

```sql
INSERT INTO team_members (team_id, subject_id)
VALUES ('facilities', '<UUID-MEMBERSHIP>')
ON CONFLICT DO NOTHING;
```

Tên team thực tế có thể khác theo deployment. Kiểm tra:

```sql
SELECT id, name
FROM teams
ORDER BY id;
```

## 6. Script hiện có

Script demo hiện tại không phải công cụ cấp account production:

- `sirocco-core/scripts/init.mjs`: tạo realm và tài khoản demo local.
- `sirocco-schoolops/scripts/sync-demo-users.mjs`: đồng bộ một số tài khoản G03 và binding local.
- `sirocco-schoolops/scripts/seed-university-demo.mjs`: tạo thêm account backup và dữ liệu demo.

Các script này:

- dùng mật khẩu demo;
- ghi dữ liệu giả lập;
- có thể tạo/điền dữ liệu nghiệp vụ;
- không thay thế quy trình cấp quyền người thật.

Không chạy seed trong deployment production.

## 7. Kiểm tra sau cấp quyền

Kiểm tra bằng tài khoản mới ở trình duyệt/profile riêng.

### Kiểm tra identity

1. Đăng nhập thành công.
2. Gọi hoặc quan sát `/api/me`.
3. Xác nhận `username`, `name` và `roles` đúng membership.
4. Đăng xuất và thử đăng nhập lại.

### Kiểm tra role nghiệp vụ

Theo role:

```text
reporter       → tạo và xem hồ sơ mình
coordinator    → tiếp nhận/giao hồ sơ
technician     → nhận/xử lý hồ sơ được giao
approver       → nghiệm thu/đóng đúng hồ sơ
admin          → vận hành/gói/email, không đọc G01/G03 mặc định
safety_reporter → tạo hoặc xem G03 theo ACL
safety_officer  → xử lý G03 được cấp quyền
```

### Kiểm tra truy cập bị chặn

Với tài khoản mới, thử:

- mở tài nguyên không thuộc role;
- dùng known-ID case G01/G03;
- đọc/download file không thuộc quyền;
- thực hiện action không thuộc bước;
- gọi API mutation trực tiếp.

Kết quả mong muốn là `401` hoặc `403`, không chỉ menu bị ẩn.

## 8. Thu hồi quyền

Khi nhân sự nghỉ/chuyển vai trò:

1. Thu hồi realm role trong Keycloak.
2. Chuyển `memberships.enabled=false`.
3. Xóa hoặc thay đổi team membership.
4. Xóa/thu hồi ACL G03 nếu cần.
5. Thu hồi session/token theo quy trình Keycloak.
6. Ghi audit cùng actor, thời gian và lý do.

SQL ví dụ:

```sql
UPDATE memberships
SET enabled = false
WHERE subject_id = '<UUID-MEMBERSHIP>';
```

Không xóa trực tiếp membership nếu dữ liệu lịch sử FK đang tham chiếu.

Sau thu hồi, kiểm tra lại API `/api/me` và các request case/file của phiên đang mở.

## 9. Trách nhiệm vận hành đề xuất

### Identity Administrator

- Tạo/khóa user trong Keycloak.
- Đặt mật khẩu/credential.
- Gán realm role.
- Thu hồi session.

### SchoolOps Operator

- Tạo/cập nhật `memberships`.
- Gán enabled/roles.
- Gán team G01.
- Gán ACL G03.
- Kiểm tra role sau đổi quyền.

### Business Approver

- Phê duyệt role theo chức vụ.
- Xác nhận người được gán G03 hoặc quyền nhạy cảm.
- Xác nhận thời điểm cấp/thu hồi.

### Auditor

- Kiểm tra lịch sử Keycloak.
- Kiểm tra `campus_events` hoặc audit tương ứng.
- Kiểm tra tài khoản chưa dùng, tài khoản dư quyền.
- Kiểm tra tài khoản role `admin` đặc biệt.

Vai trò `admin` trong UI chỉ là application role. Nó không thay thế Identity Administrator hoặc auditor.

## 10. Lỗ hổng cần bổ sung

Luồng production chưa đầy đủ nếu triển khai trực tiếp mà không tạo thêm:

- API quản trị user.
- UI tạo tài khoản.
- UI gán realm role.
- UI mapping identity và membership.
- UI revoke/disable account.
- Audit cụ thể cho tạo/thu hồi role.
- Quy trình duyệt 2 bước trước cấp `admin`.
- Cơ chế tạo password reset.
- Cơ chế khóa tài khoản nghỉ việc.

Trước khi giao vai trò `admin` cho người vận hành production, UI và API phải được bổ sung cùng cơ chế least privilege, audit và 2 người phê duyệt nếu được yêu cầu.

## 11. Checklist triển khai account mới

- [ ] Danh tính và vai trò đã được phê duyệt.
- [ ] User tồn tại trong Keycloak realm `sirocco`.
- [ ] Realm role đã đúng.
- [ ] Membership tồn tại trong PostgreSQL.
- [ ] `enabled=true`.
- [ ] Role trong membership khớp role đã phê duyệt.
- [ ] Identity binding đúng issuer nếu dùng binding.
- [ ] Technician đã thuộc team tương ứng.
- [ ] G03 đã có ACL/quan hệ cần thiết.
- [ ] Email consent đã được xác nhận nếu dùng thông báo.
- [ ] Tài khoản đã đăng nhập và `/api/me` hiển thị đúng.
- [ ] Đã thử request bị chặn ngoài role.
- [ ] Đã ghi actor, thời gian và lý do cấp quyền.
- [ ] Có người chịu trách nhiệm thu hồi khi thôi việc/chuyển role.
