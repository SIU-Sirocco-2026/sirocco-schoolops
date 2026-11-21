# Danh mục vai trò SchoolOps

> Các giới hạn về cấp tài khoản bên dưới mô tả cơ chế trước luồng quản lý mới.
> Nhánh phát triển bổ sung quản lý tài khoản yêu cầu admin ở cả SchoolOps/Core
> và scope connector `identity.manage`; xem [ACCOUNT-ADMIN](ACCOUNT-ADMIN.md).
> Phần Core liên quan hiện chưa commit/push, đang chờ leader Core xem xét.

Tài liệu này mô tả toàn bộ vai trò được dùng trong source hiện tại, vai trò nghiệp vụ G01/G03, vai trò môi trường lịch sử và vai trò demo.

Nguồn xác nhận chính:

- danh mục role trong Core: `sirocco-core/src/auth.ts`;
- realm role và tài khoản demo: `sirocco-core/scripts/init.mjs`;
- policy G01: `apps/api/src/g01-policy.ts`;
- manifest G01 v4: `packs/g01/v4/manifest.json`;
- policy G03: `apps/api/src/safety.ts` và `packs/g03/v3/manifest.json`;
- danh mục quyền: `docs/verification/ACCESS-MATRIX.md`.

Quyền không chỉ được quyết định bởi role. Khi đọc hoặc thay đổi hồ sơ, hệ thống còn kiểm tra:

- membership đang `enabled`;
- role tồn tại trong application membership;
- người báo là chủ hồ sơ;
- điều phối viên đang phụ trách hoặc thuộc team tiếp nhận;
- kỹ thuật viên được giao hoặc thuộc team trống;
- người nghiệm thu được gắn vào hồ sơ;
- trạng thái hồ sơ;
- G03 có `access_ids` hoặc quan hệ được cấp;
- file đã quét sạch;
- action có đúng task hiện tại.

## 1. Tổng quan role

| Role trong realm/application | Module chính | Mức quyền |
| --- | --- | --- |
| `reporter` | G01 | Tạo và theo dõi hồ sơ G01 của mình |
| `coordinator` | G01 | Tiếp nhận, giao và điều phối G01 |
| `technician` | G01 | Nhận và xử lý G01 được giao |
| `approver` | G01 | Nghiệm thu G01 được giao |
| `admin` | Vận hành, gói, danh mục | Quản trị kỹ thuật, không đọc G01/G03 mặc định |
| `safety_reporter` | G03 | Báo và theo dõi G03 theo ACL |
| `safety_officer` | G03 | Tiếp nhận, xử lý, nghiệm thu G03 theo ACL |
| `environment_officer` | G02 lịch sử đã gỡ | Vai trò cũ, không còn module vận hành |
| `environment_ingestor` | G02 lịch sử đã gỡ | Vai trò cũ, không còn module vận hành |
| `sensor` | G02 lịch sử đã gỡ | Vai trò ingest cũ được nêu trong tài liệu Phase 5 |

### Role hợp nhất G03

Trong source hiện tại:

```text
safety
safety_reviewer
```

là hai tài khoản demo/persona, nhưng không phải hai realm role riêng biệt.

Cả hai account đều gán realm role `safety_officer`. Manifest G03 dùng cùng `safety_officer` cho:

- coordinator;
- technician;
- approver.

Sự khác biệt giữa `safety` và `safety_reviewer` trong tài khoản demo chủ yếu là kịch bản/vai trò nghiệp vụ trong lúc demo. Quyền thật vẫn đến từ:

- role `safety_officer`;
- người là reporter hay người chịu trách nhiệm;
- ACL `access_ids`;
- trạng thái/task của hồ sơ.

Không thay đổi policy G03 bằng cách gán thêm role mới nếu chưa bổ sung manifest, migration, scope và test.

## 2. `reporter`

### Vai trò

Người báo sự cố cơ sở vật chất G01.

### Kích hoạt

- realm role: `reporter`;
- application membership: `reporter`;
- membership phải đang `enabled`.

### Công việc được phép

- Xem trang Cơ sở vật chất.
- Tạo hồ sơ G01.
- Chọn Campus → Tầng → Phòng trong form mới.
- Nhập tiêu dung và mô tả tối thiểu.
- Gắn QR phòng nếu room URL chứa `roomId`.
- Bổ sung hồ sơ do mình tạo khi ở trạng thái `supplement`.
- Gửi lại (`resubmit`) sau khi bổ sung.
- Rút hồ sơ (`withdraw`) ở trạng thái phù hợp.
- Xem kết quả và timeline của hồ sơ mình được phép đọc.
- Nhận email vòng đời nếu đã cấu hình và `opted_in`.

### Mốc email

Reporter có thể nhận:

- `g01.case.created`: hồ sơ được tiếp nhận.
- `g01.supplement.requested`: hồ sơ cần bổ sung.
- `g01.case.closed`: hồ sơ được phê duyệt và đóng.

Email không chứa tiêu đề, mô tả, tệp hoặc access token.

### Không được phép

- Đọc hồ sơ G01 của người khác nếu không có quan hệ.
- Tiếp nhận, giao, xử lý hoặc nghiệm thu.
- Đọc G03 nếu không có `safety_reporter` hoặc ACL G03.
- Quản trị gói.
- Quản trị vận hành.
- Xem thông tin bảo trì có hạn hoặc tài sản do role không có quyền.

### Điều kiện đọc case

Trong G01, reporter chỉ đọc được khi:

```text
reporter_id = tài khoản hiện tại
và role = reporter
```

G01 không phân quyền theo "người đã từng tạo case" nếu account đã bị thu hồi role.

## 3. `coordinator`

### Vai trò

Điều phối tiếp nhận và giao việc G01.

### Kích hoạt

- realm role: `coordinator`;
- application membership: `coordinator`;
- membership phải đang `enabled`;
- G01 routing mới có thể yêu cầu thêm team/intake team.

### Công việc được phép

- Xem hồ sơ G01 trong phạm vi điều phối.
- Claim intake khi hồ sơ thuộc team chưa có điều phối.
- Chuyển điều phối viên.
- Tiếp nhận hồ sơ ở trạng thái `verification`.
- Trả hồ sơ để bổ sung, kèm lý do.
- Từ chối hoặc đánh dấu trùng nếu được route G01 cho phép.
- Giao kỹ thuật viên và approver ở trạng thái `assignment`.
- Đặt hạn xử lý.
- Thay kỹ thuật viên hoặc approver khi task cho phép.
- Đặt mức ưu tiên.
- Theo dõi SLA và tổng quan G01.

### Trạng thái và action

| Trạng thái | Action chính |
| --- | --- |
| `verification` | `accept`, `return_info`, `reject`, `mark_duplicate`, `claim_intake`, `set_priority` |
| `assignment` | `assign` |
| `assigned` | `reassign_technician`, `replace_approver` |
| `in_progress` | `reassign_technician`, `replace_approver` |
| `acceptance` | `replace_approver` |
| `budget_review` | `replace_approver` |

### Không được phép

- Nhận xử lý kỹ thuật như technician.
- Tự nghiệm thu kết quả.
- Giao cho technician/approver không còn membership hoạt động.
- Giao sai role.
- Quản trị gói.
- Đọc G03 trừ khi đồng thời có role G03 và ACL.

### Điều kiện routing

Với G01 routing mới:

- coordinator chỉ điều phối case thuộc intake team của họ;
- team membership phải khớp;
- coordinator cần là người claim hoặc được gán.

## 4. `technician`

### Vai trò

Kỹ thuật viên nhận, ghi và xử lý G01.

### Kích hoạt

- realm role: `technician`;
- application membership: `technician`;
- membership đang `enabled`;
- nên thuộc team G01 phù hợp.

### Công việc được phép

- Xem case được giao trực tiếp.
- Xem case đang `assigned` chưa người nhận khi thuộc team case.
- Nhận xử lý bằng `receive`.
- Ghi chẩn đoán.
- Ghi biện pháp và kết quả.
- Lưu chi phí thực tế trong G01 v4 nếu có.
- Xin phê duyệt ngân sách khi quy trình yêu cầu.
- Tải bằng chứng.
- Chờ hoặc tiếp tục xử lý.
- Gửi nghiệm thu khi đủ điều kiện.
- Nhận email giao việc.

### Điều kiện nhận/xử lý

Technician chỉ nhận case khi:

```text
technician_id = tài khoản hiện tại
hoặc case assigned, chưa có technician và tài khoản thuộc team_id
```

Technician không thể tự nhận case khi:

- approver đã là chính tài khoản đó;
- case không thuộc team;
- case đã bị archive;
- workflow chưa ở trạng thái `ready`.

### Bằng chứng

- Chỉ PNG/JPEG/PDF/TXT.
- Tối đa 10 MB.
- Tệp cần quét sạch mới dùng được.
- Bằng chứng phải thuộc lần xử lý hiện tại.
- Không upload thay thế bằng hành vi gửi lặp.

### Không được phép

- Nghiệm thu chính công việc mình xử lý.
- Sửa kết quả sau khi gửi nghiệm thu ngoài action được cho phép.
- Thao tác case không được giao.
- Xem G03 trừ khi có role G03/ACL.
- Quản trị gói.

### Mức G01

- G01 v1/v2: lưu và gửi kết quả.
- G01 v3/v4: chẩn đoán, chờ công việc, chi phí, xin ngân sách và hoàn thành theo action còn hiệu lực.

## 5. `approver`

### Vai trò

Người nghiệm thu G01.

### Kích hoạt

- realm role: `approver`;
- application membership: `approver`;
- membership đang `enabled`.

### Công việc được phép

- Xem case được gắn làm approver.
- Phê duyệt và đóng G01 ở trạng thái `acceptance`.
- Trả xử lý về technician ở trạng thái `acceptance`.
- Phê duyệt hoặc từ chối ngân sách ở `budget_review`.
- Thay approver nếu coordinator được phép thay.

### Nguyên tắc độc lập

Approver không được nghiệm thu case do chính mình xử lý.

Điều kiện server:

```text
approver_id = tài khoản hiện tại
technician_id != tài khoản hiện tại
```

### Không được phép

- Tự nhận và sửa kỹ thuật case rồi tự phê duyệt.
- Tiếp nhận hồ sơ thay coordinator.
- Giao case nếu không có quyền coordinator.
- Xem G03 trừ khi có role/ACL G03.

### Action theo trạng thái

| Trạng thái | Action |
| --- | --- |
| `acceptance` | `approve`, `return_work` |
| `budget_review` | `approve_budget`, `reject_budget` |

## 6. `admin`

### Vai trò

Quản trị kỹ thuật SchoolOps.

### Kích hoạt

- realm role: `admin`;
- application membership: `admin`;
- membership đang `enabled`.

### Công việc được phép

- Xem và nạp gói G01/G03.
- Kích hoạt gói sau validation.
- Xem lịch sử validation/activation.
- Cấu hình tiếp nhận G01.
- Cấu hình team điều phối/kỹ thuật viên.
- Xem giám sát vận hành G01.
- Xem trạng thái worker, database, scan queue và notification queue.
- Cấu hình email Reporter/Technician.
- Quản trị danh mục cơ sở.
- Ghi bảo trì tài sản.
- Xem chi phí tài sản trong API danh mục.

### Công việc vận hành khác

- Tài khoản quản trị bundle kỹ thuật không mặc định biết nội dung case.
- Admin có thể chỉnh route/team bằng API routing chỉ trong policy G01.
- Admin có thể xem SMTP trạng thái bật/tắt; không xem secret SMTP qua dashboard.

### Không được phép mặc định

- Tạo hoặc xem G01 case.
- Thực hiện action G01.
- Tải bằng chứng G01.
- Đọc G03, kể cả biết case ID.
- Là approver/technician/coordinator nếu không đồng thời có role đó.
- Xem hoặc thao tác G02 đã gỡ.

### Giới hạn quan trọng

Role `admin` trong application không cấp quyền tạo tài khoản hoặc role trong Keycloak.

Tạo tài khoản cần:

- Keycloak Realm/Identity Administrator;
- database operator để tạo membership;
- người duyệt nghiệp vụ.

## 7. `safety_reporter`

### Vai trò

Người báo an toàn G03.

### Kích hoạt

- realm role: `safety_reporter`;
- application membership: `safety_reporter`;
- membership đang `enabled`;
- case G03 cần grant `access_ids` hoặc quan hệ phù hợp.

### Công việc được phép

- Tạo phản ánh G03.
- Nhập category rủi ro vật lý và mức emergency.
- Theo dõi case G03 do mình báo.
- Bổ sung khi case ở `supplement`.
- Gửi lại bằng `resubmit`.
- Xem/đọc file G03 nếu ACL vẫn cho phép.
- Xem notification G03 trong scope.

### Không được phép

- Tiếp nhận G03.
- Giao technician.
- Ghi internal note.
- Xem access log.
- Xem case G03 khác không được cấp.
- Nhập dữ liệu cá nhân thật trong demo.
- Thực hiện action G01 hoặc G02.

Role một mình không đủ; G03 còn phải kiểm tra `access_ids`.

## 8. `safety_officer`

### Vai trò

Cán bộ an toàn G03 làm intake, technician và approver trong cùng role.

### Kích hoạt

- realm role: `safety_officer`;
- application membership: `safety_officer`;
- membership đang `enabled`;
- case cần grant `access_ids`.

### Công việc được phép

- Tiếp nhận G03.
- Ghi triage an toàn.
- Ghi containment và referred.
- Giao technician/approver G03.
- Nhận xử lý G03.
- Ghi biện pháp và kết quả.
- Gửi nghiệm thu.
- Nghiệm thu G03 khi được gắn approver.
- Bổ sung note nội bộ.
- Xem access log G03 khi đúng case được cấp quyền.

### Trách nhiệm theo task

| Trạng thái G03 | Action |
| --- | --- |
| `verification` | `accept`, `return_info`, `triage_safety` |
| `supplement` | Không được làm thay reporter |
| `assignment` | `assign` |
| `assigned` | `receive`, `reassign_technician`, `replace_approver` |
| `in_progress` | `save_work`, `submit` |
| `acceptance` | `approve`, `return_work` |

### Ghi chú nội bộ

Chỉ `safety_officer` được:

- đọc ghi chú nội bộ G03;
- tạo ghi chú nội bộ;
- xem access log.

Tài khoản vẫn cần `canReadCase` trên case cụ thể.

## 9. `safety_reviewer`

`safety_reviewer` không phải realm role độc lập trong source hiện tại.

Đây là tài khoản demo:

```text
username: safety_reviewer
realm role: safety_officer
```

Trong kịch bản demo, nó đại diện người nghiệm thu G03. Quyền vẫn đến từ:

- role `safety_officer`;
- `approver_id` của case G03;
- `access_ids`;
- trạng thái `acceptance`.

Không xem case G03 ngoài scope.

Không dùng tên `safety_reviewer` trong authorization check backend trừ khi source được nâng cấp toàn bộ để:

- thêm role vào Core;
- thêm realm role;
- thêm membership;
- thêm manifest G03;
- thêm test ACL.

## 10. `environment_officer`

Vai trò legacy của G02 đã gỡ khỏi SchoolOps.

### Trạng thái hiện tại

- không còn module vận hành G02;
- bookmark G02 trả 410;
- API G02 không còn tác nghiệp;
- role cũ được loại khỏi membership trong migration retirement;
- dữ liệu lịch sử được bảo toàn ngoài luồng vận hành.

Trong tài liệu cũ, role này phụ trách:

- xem nguồn/quan trắc trong phạm vi;
- nhận hồ sơ quan trắc G02;
- tiếp nhận, xử lý và đóng G02 theo routing cũ.

Role không được xem như role G01 hoặc G03.

## 11. `environment_ingestor`

Vai trò legacy của G02.

Trong source cũ, role này được dùng cho pipeline ingest/đọc quan trắc theo phạm vi. G02 đã retirement, nên role không còn quyền vận hành mới.

Không cấp role này cho account production trừ khi phục vụ migration hoặc đối soát dữ liệu cũ có chủ trương rõ ràng.

## 12. `sensor`

`sensor` được ghi trong tài liệu acceptance legacy/Phase 5.

Theo tài liệu:

- chỉ POST dữ liệu ingestion/replay được cấp;
- không đọc hồ sơ;
- không đọc file;
- không xem nguồn;
- không xem lineage.

Trong danh mục realm role Core hiện tại, `sensor` chưa nằm trong `Role[]`. Nếu cần vai trò này hoạt động trong một deployment mới, cần quyết định:

1. Thêm realm role `sensor`.
2. Thêm role vào `src/auth.ts`.
3. Thêm membership và ingestion grant.
4. Thêm policy API cho source cụ thể.
5. Bổ sung test 401/403/known-ID.

Không giả sử `sensor` có sẵn chỉ vì tài liệu cũ.

## 13. Tài khoản không đăng nhập

Mọi request API đều cần Bearer access token hợp lệ.

Kết quả:

- thiếu token: `401 UNAUTHENTICATED`;
- token sai hoặc hết hạn: `401 INVALID_TOKEN`;
- không có membership hoặc membership bị tắt: `403 MEMBERSHIP_DISABLED`;
- role không phù hợp: `403` theo endpoint;
- known-ID ngoài scope: thường `404 NOT_FOUND` để tránh lộ sự tồn tại.

Không cho phép client tự bổ sung role bằng dữ liệu request.

## 14. Role đa vai trò

Một tài khoản có thể có nhiều role.

Ví dụ:

```text
coordinator + technician
approver + admin
```

Trong G01, role tăng thêm quyền action hoặc scope tương ứng. Tuy vậy, guard độc lập vẫn áp dụng:

- approver không được nghiệm thu việc mình xử lý;
- technician không được tự mở case ngoài team/grant;
- coordinator chỉ điều phối team được gán;
- admin không đọc G01/G03 chỉ nhờ role admin.

Tài khoản có cả G01 và G03 cần có cả:

- membership G01 role tương ứng;
- role G03 tương ứng;
- ACL G03 nếu là G03.

## 15. Ma trận tổng hợp

| Role | G01 đọc | G01 action | G03 đọc | G03 action | Gói | Vận hành | Danh mục |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `reporter` | Case mình | Tạo/bổ sung/rút | Không mặc định | Không | Không | Không | Đọc hạn chế |
| `coordinator` | Case theo team/phụ trách | Tiếp nhận/giao/chuyển | Không mặc định | Không | Không | Không | Đọc hạn chế |
| `technician` | Case giao/team | Nhận/xử lý/bằng chứng | Không mặc định | Không | Không | Không | Đọc hạn chế |
| `approver` | Case được gắn | Nghiệm thu/ngân sách | Không mặc định | Không | Không | Không | Đọc hạn chế |
| `admin` | Không mặc định | Không | Không mặc định | Không | Có | Có | Có |
| `safety_reporter` | Không mặc định | Không | Case ACL/mình báo | Tạo/bổ sung | Không | Không | Không |
| `safety_officer` | Không mặc định | Không | Case ACL/phụ trách | Tất cả task G03 trong scope | Không | Không | Không |
| `environment_officer` | Không | Không | Không | Không | Không | Không | Không |
| `environment_ingestor` | Không | Không | Không | Không | Không | Không | Không |
| `sensor` | Không | Không | Không | Không | Không | Không | Không |

## 16. Quy tắc thu hồi

Khi role bị thu hồi:

1. Xóa realm role trong Keycloak.
2. Cập nhật `memberships.roles`.
3. Dùng `enabled=false` nếu khóa toàn bộ account.
4. Xóa team membership G01 nếu cần.
5. Xóa hoặc thu hồi G03 ACL.
6. Kiểm tra notification và email opt-in.
7. Thu hồi session/token.
8. Ghi audit.

Sau thu hồi, API phải kiểm tra lại membership tại mỗi request. Không chỉ dựa vào token đã phát trước đó.

## 17. Checklist khi cấp role

- [ ] Đã xác minh danh tính.
- [ ] Đã xác nhận role nghiệp vụ.
- [ ] Membership đang `enabled`.
- [ ] Realm role khớp application role.
- [ ] Đã gán team G01 nếu là coordinator/technician.
- [ ] Đã gán approver/technician đúng hồ sơ.
- [ ] Đã gán ACL G03 nếu cần.
- [ ] Không gán `admin` nếu không vận hành kỹ thuật.
- [ ] Không gán G02 legacy role.
- [ ] Đã kiểm tra `/api/me`.
- [ ] Đã thử one valid case và một known-ID ngoài quyền.
- [ ] Đã ghi actor, thời gian và lý do.
