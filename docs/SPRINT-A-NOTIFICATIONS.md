<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sprint A: giao G01 đến inbox

Đã triển khai trên working tree ngày 15/11/2026, nền SchoolOps `d207aef7cca28c5e42bc9223b91f70f1fefb9778`, Core `b4f3cc4e0f09b65e13eebb245f2c2bd2cb554a89`. Chưa là bản phát hành hoặc nghiệm thu toàn Sprint A. Không thay source Core hay dependency; SDK Core có sẵn được chép từ demo riêng sau khi đối chiếu SHA-256 với `infra/core-dependency.json`.

## Contract và transaction

`executeCommand` trong [outbox.ts](../apps/api/src/outbox.ts) hoàn tất projection giao việc, gọi `recordCaseEvent`, ghi delivery rồi commit trong **cùng transaction SchoolOps**. Không phát thông báo khi mới ghi `action_requested`, khi Core chưa xác nhận kết quả, hoặc khi giao bị từ chối. Core và SchoolOps vẫn dùng cơ chế đối soát workflow hiện có; không có distributed transaction mới.

| Thuộc tính | Contract |
| --- | --- |
| Event | `case_events.id` kiểu bigint, biểu diễn chuỗi ở API; action `assign`, pack `g01` |
| Delivery event type | `g01.assignment.created` |
| Aggregate | `g01_case`, ID từ `cases.id` |
| Version | `notification_deliveries.schema_version=1`; khác version chuyển dead-letter |
| Payload | Không sao chép payload audit; chỉ giữ event/case reference |
| Cá nhân | Membership enabled, role technician, đúng `technician_id`, qua `canReadCase` |
| Tổ | Membership enabled, role technician, có binding trong `team_members` của `team_id`, qua `canReadCase` |
| Chống trùng | Unique `(event_id,recipient_id,channel)`; kênh `in_app` |
| Giao lại | Event mới ở revision mới tạo delivery mới; không replay workflow để gửi lại thông báo |

`recipientId`, role hay địa chỉ trong request không quyết định người nhận. Không gửi riêng cho approver/coordinator; không phát thông báo cho action `reassign_technician` trong contract này. Recipient của tổ được chốt lúc transaction giao việc hoàn tất. Thành viên thêm vào tổ sau đó không tự nhận thông báo lịch sử.

Migration **26** ở [notification-db.ts](../apps/api/src/notification-db.ts) tạo `notification_deliveries`, index claim/lease/dead-letter, bảng quyền operator và audit redrive; thêm `delivery_id` unique, `read_at` và index inbox vào `case_notifications` hiện có. Dữ liệu G03 cũ giữ nguyên; pipeline G03 tiếp tục dùng cơ chế cũ. Migration chạy trong transaction/advisory lock của migration helper hiện có. Không backfill các lần giao G01 trước migration.

## Worker và giới hạn retry

[notifications.ts](../apps/api/src/notifications.ts) claim bằng một statement `FOR UPDATE SKIP LOCKED`, commit trước dispatch. Mỗi batch claim dùng token lease mới; worker cũ không thể ghi kết quả sau khi bị reclaim. Attempts tăng lúc claim, nên cả crash lặp cũng hết budget. Lease hết hạn cho phép claim lại, kể cả khi process worker trước chưa khởi động lại.

Dispatch chỉ thực hiện truy vấn PostgreSQL trong transaction ngắn: kiểm membership/team/case hiện tại, gọi `canReadCase`, ghi inbox idempotent, đổi delivery thành delivered. Không gọi transport mạng trong transaction. Inbox và kết quả delivery commit cùng nhau; mất lease trước bước ghi kết quả làm rollback inbox. `ON CONFLICT` bảo vệ lần xử lý lại khi inbox đã tồn tại. `read_at` độc lập với trạng thái delivery.

| Biến worker | Mặc định | Giới hạn |
| --- | --- | --- |
| `NOTIFICATION_WORKER_ENABLED` | `true` | `true`/`false` |
| `NOTIFICATION_IN_APP_ENABLED` | `true` | `true`/`false` |
| `NOTIFICATION_BATCH_SIZE` | 10 | 1–100 |
| `NOTIFICATION_LEASE_MS` | 30000 | 1000–300000 |
| `NOTIFICATION_POLL_MS` | 1000 | 100–60000 |
| `NOTIFICATION_MAX_ATTEMPTS` | 5 | 1–20 |
| `NOTIFICATION_BASE_DELAY_MS` | 1000 | 100–60000 |
| `NOTIFICATION_MAX_DELAY_MS` | 60000 | 100–3600000, không nhỏ hơn base |
| `NOTIFICATION_JITTER_MS` | 500 | 0–10000 |

Delay bằng `min(maxDelay, baseDelay * 2^(attempts-1) + jitter)`, toàn bộ delay không vượt trần. Không hỗ trợ lease heartbeat; giữ batch nhỏ và lease đủ cho dispatch DB ngắn. Cấu hình không hợp lệ làm worker từ chối khởi động.

Mã lỗi được lưu: `TEMPORARY_DELIVERY_FAILURE`, `RECIPIENT_ACCESS_REVOKED`, `UNSUPPORTED_EVENT`, `ATTEMPTS_EXHAUSTED`. Không lưu exception message, title, mô tả, token hay file bytes. Lỗi không xác định được retry có giới hạn. API notification chuyển lỗi DB thành thông báo chung, không đẩy exception thô sang logger dùng chung.

## Inbox và quyền operator

Giao diện G01 có danh sách thông báo, trang cũ hơn, trạng thái đã đọc, nút làm mới và mở hồ sơ qua route G01 hiện có. API được mô tả trong [OpenAPI](openapi.yaml).

| API | Quyền/đặc điểm |
| --- | --- |
| `GET /api/g01/notifications?limit=25&before=ID` | User hiện tại, membership/role/team và `caseScopeSql` trong cùng SQL snapshot; ID số giảm dần |
| `GET /api/g01/notifications/:id` | Ownership và ACL hiện tại, 404 nếu không được xem |
| `POST /api/g01/notifications/:id/read` | Body `{}`, ownership và ACL; idempotent |
| `GET /api/notification-operations/dead-letter` | `can_view`; chỉ ID delivery/event, attempts, mã lỗi và thời gian; UUID giảm dần |
| `GET /api/notification-operations/stats` | `can_view`; count theo state, retries trong budget hiện tại và tuổi pending lớn nhất |
| `POST /api/notification-operations/:id/redrive` | `can_redrive`, body `{"reason":"..."}`, header `Idempotency-Key: UUID` |

Không có quyền operator mặc định, kể cả role admin. Tài khoản operator phải là membership còn enabled và được provision rõ trong `notification_operator_grants` bởi quản trị database theo quy trình cấp quyền hiện có. Ví dụ SQL sau khi thay UUID bằng membership được duyệt:

```sql
INSERT INTO notification_operator_grants(subject_id,can_view,can_redrive)
VALUES ('OPERATOR_UUID'::uuid,true,false)
ON CONFLICT(subject_id) DO UPDATE SET can_view=excluded.can_view,can_redrive=excluded.can_redrive;
```

Chỉ cấp `can_redrive=true` cho người được duyệt xử lý lại. Thu hồi bằng cách đổi cờ hoặc xóa grant. Grant này không tham gia ACL case và không cấp quyền đọc nội dung G01/G03. Không có giao diện quản trị grant/redrive trong sprint này; operator dùng API hoặc công cụ HTTP nội bộ.

Khi có dead-letter: xem mã lỗi chung → kiểm tra nguyên nhân trong đúng phạm vi quyền → sửa membership/policy/cấu hình nếu phù hợp → gửi redrive với lý do nghiệp vụ ngắn, không chứa nội dung hồ sơ hoặc secret. Redrive ghi actor/reason/request ID/time/delivery trong `notification_redrive_events`, giữ delivery ID và đưa về pending, attempts=0. Worker vẫn kiểm lại ACL; redrive không phục hồi quyền đã thu hồi. Cùng khóa và lý do là no-op kể cả sau lần lỗi tiếp theo; dùng lại khóa với lý do khác trả 409. Một lần redrive mới có chủ đích cần UUID mới. Chỉ redrive từ dead-letter; các state khác không bị thay đổi.

## Tắt worker và đường lui

Trên deployment cần quay lui, đặt `NOTIFICATION_WORKER_ENABLED=false` hoặc `NOTIFICATION_IN_APP_ENABLED=false` trong `.env`, rồi recreate riêng worker với đúng tập file Compose của deployment. Ví dụ Connected:

```powershell
docker compose -f compose.yaml -f compose.connected.yaml up -d --no-deps worker
```

Intent mới vẫn được ghi cùng workflow G01; pending/audit/inbox không bị xóa. Một dispatch đang chạy có thể hoàn tất trước khi worker cũ dừng. Không dùng xóa bảng hay hạ migration làm thao tác quay lui thường lệ. Sửa lỗi rồi bật worker lại; nếu lỗi ACL, kiểm policy trước khi redrive. Tắt pack G01 cũng dừng lane dispatch và chặn API inbox theo middleware pack hiện có. Operator metadata vẫn có thể xem để đối soát.

## Kiểm chứng và giới hạn

Windows, Node `v26.1.0`, pnpm `11.25.0`, PostgreSQL `17.11` trong container riêng `schoolops-sprint-a-postgres`, chỉ bind loopback port `19426`. Project SIU gốc và cặp Connected hiện có không được migrate/rebuild/dừng trong lượt này. Phiên bản Node chạy kiểm thử khác bản ghim `.nvmrc`; cần chạy lại CI trên phiên bản dự án trước phát hành.

Đạt: typecheck và build cả API/web; API thông thường 58 pass/7 skip; script tests 50 pass; source audit; bộ notification tập trung **20 pass/0 skip**, gồm migration cài mới đầy đủ và chạy lặp, upgrade có inbox G03 cũ, giao cá nhân/tổ qua HTTP, rollback intent, replay/revision, hai worker, lease expiry/stale completion (kể cả hết lease giữa lúc ghi inbox), phục hồi inbox, retry đến giới hạn, crash hết budget, quyền đọc/dispatch bị thu hồi, operator/redrive idempotency và tắt dispatch.

Test HTTP assignment dùng workflow giả lập, nhưng đi qua router G01, PostgreSQL, executor và repository thật. Test inbox cố ý đặt principal có role khác để xác nhận quyết định quyền dựa vào database hiện tại. Test authentication/JWT hiện có chạy trong bộ API thường. Chưa chạy notification xuyên SSO/Connected Core/Flowable thật hoặc cả cặp backup/restore deployment trên source mới.

Bộ test web lượt đầu: 17 pass, 1 fail do lệch CSV B5 và `campus-survey.ts`. Lượt rà soát tiếp theo đã đồng bộ chuỗi nguồn và tổng 3 phòng theo nội dung CSV “2 phòng + 1 phòng khách sạn”; test web hiện đạt 18/18. Giữ nguyên CSV người dùng đã sửa.

Playwright qua component harness với API giả lập đạt 5 kiểm tra: inbox chưa đọc, đánh dấu đã đọc, không tràn ngang mobile, refresh bỏ nội dung bị thu hồi, mở đúng route case. Screenshot và report ở `test-results/notifications/`, không phải bằng chứng E2E đăng nhập.

Chạy kiểm thử PostgreSQL trên database kỹ thuật **riêng**, tên được guard trong test; không dùng database vận hành. Thay `TEST_PASSWORD` bằng mật khẩu container test, không dùng credential SIU:

```powershell
$env:NOTIFICATION_TEST_DATABASE_URL='postgresql://postgres:TEST_PASSWORD@127.0.0.1:19426/schoolops_business_tests_notifications_fresh'
$env:DATABASE_URL=$env:NOTIFICATION_TEST_DATABASE_URL
pnpm.cmd --filter @sirocco/api exec tsx --test test/notifications.test.ts test/notifications.integration.test.ts test/notifications-workflow.integration.test.ts
$env:NOTIFICATION_RECOVERY_SCOPE='isolated-business-check'
$env:NOTIFICATION_TEST_POSTGRES_CONTAINER='schoolops-sprint-a-postgres'
pnpm.cmd --filter @sirocco/api exec tsx test/notification-recovery.verify.ts
```

Verifier recovery chủ động thêm fixture tổng hợp vào database test, dùng pg_dump/pg_restore trong container đã kiểm port, tạo database restore mới, không ghi đè nguồn. Report `test-results/notification-recovery.json`: fingerprint delivery pending/event giống nhau sau restore; worker ở restore giao thành công; chạy lại không trùng inbox; nguồn vẫn pending và nguyên fingerprint. Container test được dừng sau kiểm chứng và giữ dữ liệu test để xem lại. Đây là recovery riêng dữ liệu notification trên PostgreSQL, không thay report recovery cả cặp Core/SchoolOps.

Cần trước release: review độc lập; chạy lại toàn suite/Connected E2E và recovery cặp trên commit clean; ghi SHA hai repo, image digest và migration 26 vào report. Các checkbox nghiệm thu cuối sprint trong tài liệu kế hoạch vẫn chờ gate này. Không có SMTP, webhook, broker hoặc cam kết exactly-once ngoài in-app.

## Rà soát khả năng nhập dữ liệu ngày 15/11/2026

Đã bổ sung [bộ import và hướng dẫn 71 phòng theo danh sách người dùng](../data/institutions/siu-rooms.README.md). Không tạo mã cho 7 khu vực chưa có mã hoặc tự thêm thiết bị/nhân sự. Import trả 400 khi dữ liệu sai, resolve mã hiển thị qua `campus_room_aliases` để giữ ID case lịch sử, chặn alias mơ hồ và stale preview bằng 409. Verifier seed lặp đã bao phủ cả delivery/inbox/quyền operator/audit redrive và bỏ giả định mọi catalog phải có 107 alias.

Kiểm Connected dùng `test/seed-catalog-connected.verify.ts` trong app API, với database test `schoolops_business_tests_notifications_seedcheck` riêng và Core kỹ thuật `sirocco-continuity-core`; verifier chỉ chấp nhận project `schoolops-continuity-connected`, không dùng cấu hình SIU. Đã đạt SSO thật → import danh mục qua API → tạo G01 ở phòng không thiết bị → giao cá nhân/tổ → Core connector v2/Flowable thật → worker → inbox/đã đọc/ownership, cho cả pack 1.0.0 và 4.0.0. Nhập lại 2 lần và migrate lại giữ fingerprint case/event/command/evidence/delivery/inbox, giữ chế độ live; demo reference seeder bị chặn trong chế độ live. Report cục bộ `test-results/notifications/seed-connected.json` ghi runtime/image khi kiểm container.

Lượt này chỉ kiểm đến inbox và đánh dấu đã đọc; chưa kiểm lại submit/evidence/acceptance/đóng hồ sơ hoặc backup/restore cả cặp deployment trên source mới. Case/nhân sự kiểm thử là tổng hợp, danh sách phòng là do người dùng cung cấp, chưa có xác minh độc lập hiện trạng. Môi trường SIU đang chạy không được migrate/rebuild/nạp dữ liệu trong các lượt kiểm này.

Lượt kiểm cuối: notification/import integration 22 pass/0 skip (gồm UUID nhân sự/tổ mới, thành viên bị vô hiệu hóa, alias giữ nguyên case và chặn alias mơ hồ/stale preview); API 58 pass/7 skip; web 18 pass; script tests 54 pass; typecheck/build/source audit đạt. Docker API được build từ Dockerfile đã ghim, chạy Node `v22.16.0`; test API trong container cũng 58 pass/7 skip. Luồng Connected nêu trên đã chạy qua chính API container và dispatch bằng module worker biên dịch trong container Node 22.16.0. Image thử cục bộ `schoolops-seedcheck:local`, ID `sha256:10fdcdd5357fccc603aaf87a81154788846cd1cb2e58f693856a1c009a0d6a76`, không phải image phát hành. Container API/PostgreSQL thử được dừng sau kiểm, giữ dữ liệu/bằng chứng để xem lại.
