<!-- SPDX-License-Identifier: Apache-2.0 -->
# Điểm tiếp nối phát triển ngày 13/11/2026

**Tiếp nối 15/11/2026 – Sprint A:** đã thêm notification G01 từ audit giao việc đến inbox, migration 26, worker lease/retry/dead-letter, ACL hiện tại, redrive với quyền riêng/reason/audit/idempotency và inbox UI. Contract, cách vận hành, kết quả kiểm chứng và phần release còn thiếu nằm trong [SPRINT-A-NOTIFICATIONS.md](SPRINT-A-NOTIFICATIONS.md). Lượt rà soát tiếp theo đã sửa lỗi khảo sát B5 và bổ sung [CSV/JSON 71 phòng theo room.txt cùng hướng dẫn nhập dữ liệu](../data/institutions/siu-rooms.README.md), xử lý alias phòng giữ ID lịch sử và kiểm notification qua SSO/Core/Flowable thật với database SchoolOps riêng. Chưa triển khai source mới lên SIU hoặc thay deployment Connected hiện có; sprint vẫn chờ review và release gate.

Nguồn định hướng: README.md và `../HO-SO-HTML-SIU-SCHOOLOPS/HUONG-PHAT-TRIEN-KHA-THI.md` (tài liệu ngoài repo). Đọc lại source và report theo SHA trước khi kết luận nghiệm thu.

**Cập nhật mới nhất 14/11/2026:** đã kiểm seed SIU lặp, sửa và chạy G01 qua Connected với pack v1/v3, hoàn tất recovery cặp riêng và đối chiếu roadmap với source hiện có. Chi tiết và giới hạn bằng chứng ở phần “Kiểm chứng với Core do người dùng chỉ định” bên dưới. Các ghi chú thiếu Docker/cấu hình và việc còn lại ở phần bàn giao 13/11 phản ánh thời điểm cũ. Bước tiếp: review diff ở repo gốc, đưa thay đổi vào commit/CI của đội và chọn phần roadmap còn thiếu; chưa có review độc lập, user study hoặc gate nâng cấp G02 legacy trong lượt này.

## Các luồng cần giữ khi thay đổi

- G01: báo sự cố → xác minh → giao cá nhân/tổ → nhận xử lý → ghi kết quả và bằng chứng sạch của task hiện tại → nghiệm thu → đóng. Trả bổ sung về người báo; trả xử lý mở vòng sửa mới, cần bằng chứng mới. Các biến thể v3 có tuyến tiếp nhận, chờ vật tư, dự toán, rút/trùng/tái phát; không áp dụng assertion v1 cho mọi phiên bản.
- G03: báo tình huống → cán bộ có quyền tiếp nhận/giao/xử lý → người được giao nghiệm thu. Role đơn thuần không đủ; kiểm ACL từng case, file và access log. Admin gói không mặc định đọc case.
- Bằng chứng: upload → quarantine → checksum/quét → clean mới được đọc và dùng; liên kết đúng task/vòng sửa. Không ép tiến trình qua khi đang chờ quét.
- Command: ghi nhận trước, API/worker đối soát với Core; chờ projection khi bất định, không gửi lại mutation chỉ để lấy phản hồi đồng bộ. Replay dùng cùng idempotency key và nội dung; revision cũ phải bị chặn.
- Pack: validate → install → activate; case giữ schema/workflow/version đã ghim. Bật/tắt module giữ dữ liệu và command đã nhận.
- Connected: browser dùng Identity Core; API/worker SchoolOps dùng HTTP connector; Core sở hữu Flowable, object storage và scanner. SchoolOps không nhận secret quản trị trực tiếp các dịch vụ đó.
- G02 đã retirement; API tombstone 410, không khôi phục chức năng từ mô tả cũ trong UNIVERSITY-WORKFLOWS.md.
- Phục hồi: snapshot nhất quán cả hai deployment, mã hóa bằng khóa operator; restore project/network/cổng mới; đối chiếu fingerprint/checksum rồi thử đăng nhập, tiếp tục case, quyền và replay.

## Thay đổi và kiểm chứng lượt này

Tách prerequisite catalog của verifier G01 sang `scripts/g01-catalog-fixture.mjs`, giữ sửa đổi có sẵn cho phép thêm phòng SIU. Test hồi quy chấp nhận catalog nhỏ và catalog tổng 107 phòng, đồng thời từ chối thiếu fixture. Catalog 107 phòng trong unit test là dữ liệu tổng hợp, không phải bằng chứng seed SIU thật.

Chạy `node --test scripts/test/g01-catalog-fixture.test.mjs` và `node --check scripts/verify-g01.mjs`: đạt. Chưa chạy integration/backup/restore: Docker API pipe trả permission denied trong phiên thực thi. Không coi quyền filesystem là bằng chứng quyền Docker đã hoạt động.

## Công việc tiếp theo

1. Đối chiếu verifier SIU hiện có (`verify-siu.mjs`, `verify-siu-halls.mjs`), bổ sung seed lặp không trùng và không sửa case vận hành.
2. Sửa harness G01 nhận diện Connected; hiện vẫn gọi Flowable qua API container và ghim expectation g01 v1. Không công bố verifier này hỗ trợ Connected chỉ từ unit test catalog.
3. Khi Docker truy cập được, chạy kiểm kết nối rồi diễn tập `backup:pair:create`/restore riêng theo CONNECTED-CORE.md. Không chạy bộ gây lỗi trên môi trường dùng chung.
4. Sau bằng chứng phục hồi, đối chiếu SLA/notification/dashboard hiện có với roadmap trước khi bổ sung để tránh xây trùng.

Đường lui cho thay đổi catalog: revert riêng helper, test và phần gọi helper; không đụng database, seed, cấu hình hoặc thay đổi chưa commit có trước lượt này.

## Tiếp nối ngày 14/11/2026

Đã đọc lại README, hai verifier SIU, script `configure-siu.mjs` và roadmap ngoài repo. Hai verifier SIU hiện kiểm giao diện/catalog nhưng chưa chạy lại seed. Seed SIU đã có transaction, advisory lock và batch marker để bỏ qua batch đã áp dụng.

Bổ sung `demo:verify:siu-seed`: chỉ nhận demo kỹ thuật riêng đã seed SIU và có case vận hành; từ chối project chung `schoolops-siu`/`sirocco-siu`, đối chiếu checkout sở hữu container. Chạy lại `configure-siu.mjs` hai lần, yêu cầu `alreadyApplied`, so count và fingerprint toàn bộ row của catalog, case, event, command và evidence trước/sau. Report ghi SHA source, dirty state và revision runtime; không xuất nội dung case hoặc secret. Demo phải không có người thao tác trong lúc kiểm để tránh thay đổi đồng thời làm sai lệch phép so sánh.

```powershell
pnpm demo:verify:siu-seed D:/SchoolOps-Isolated D:/SchoolOps-Private/seed-report --isolated-demo
```

Đường dẫn trên là ví dụ, không phải deployment đã tạo. Script không seed lần đầu và không tạo case thay operator. Trước khi chạy cần cấu hình/demo riêng đã có batch SIU và case đang tồn tại.

Kiểm tra thực tế: `node --test scripts/test/siu-seed-repeat.test.mjs scripts/test/g01-catalog-fixture.test.mjs` đạt 5 test; `node --check` cho verifier SIU seed và G01 đạt; `git diff --check` đạt. Chưa có bằng chứng integration cho seed lặp.

Docker truy cập được sau khi chạy ngoài sandbox; label container `schoolops-siu-api-1` trỏ về checkout này, runtime revision `d207aef7cca28c5e42bc9223b91f70f1fefb9778`. Tuy nhiên checkout hiện không có `.env` và `.local`; chưa thể chạy verifier kết nối hoặc backup/restore đúng cấu hình. Không suy diễn secret hoặc tái tạo cấu hình trên deployment đang chạy. Chưa chạy bài gây lỗi, chưa dừng dịch vụ và chưa backup/restore.

Còn lại: sửa harness G01 cho Connected và phiên bản pack (vẫn đang gọi Flowable trực tiếp và assertion v1); khôi phục cấu hình operator cho demo riêng rồi kiểm connection, seed lặp và recovery; sau bằng chứng recovery mới đối chiếu SLA/notification/dashboard. Đường lui lượt này: gỡ script `verify-siu-seed.mjs`, helper/test `siu-seed-repeat`, lệnh package và mục tài liệu này; không sửa database hoặc thay đổi catalog có sẵn.

Theo chỉ dẫn tiếp theo của người dùng, đã chạy `pnpm demo:init` thành công với project riêng `schoolops-continuity-check`, web port 18098 và auth port 18198. Secret mới nằm trong `.env`; `.env` và realm sinh tự động được Git ignore. Năm test `scripts/test/init-secrets.test.mjs` đạt. Chưa khởi động stack. Đây là cấu hình demo tích hợp mới, không phải credential của SIU đang chạy hoặc cấu hình Connected; Connected cần connector Core và checkout SchoolOps mới theo `CONNECTED-CORE.md`.

### Kiểm chứng với Core do người dùng chỉ định

Core gốc là `D:/PMNM/sirocco-core`, SHA `b4f3cc4e0f09b65e13eebb245f2c2bd2cb554a89`; cấu hình của nó thuộc SIU đang chạy. Đã tạo clone local riêng tại `D:/PMNM/continuity-demo/core` và `D:/PMNM/continuity-demo/schoolops`, đưa các sửa đổi SchoolOps vào clone kiểm chứng. Không đổi cấu hình hoặc dừng project SIU gốc.

Cặp demo riêng: Core project `sirocco-continuity-core` (web 19095, Identity 19185), SchoolOps project `schoolops-continuity-connected` (web 19096). Mỗi bên có `.env` riêng, connector v2 được khởi tạo và đăng ký trên Core riêng. Core artifact đã kiểm SHA-256 theo manifest.

Harness G01 hiện dùng driver workflow của ứng dụng: Connected dùng `RemoteWorkflow` qua connector, integrated dùng `Flowable`; không lấy secret quản trị Flowable từ Core. Assertion lịch sử dùng các truy vấn typed v2 hỗ trợ. Metadata package/schema/workflow lấy từ catalog hiện tại và tiếp tục kiểm bất biến trên case, không ép mọi pack thành v1. Luồng v3 nhận intake bằng projection của coordinator, bổ sung repair mode/chẩn đoán/nghiệm thu và tải PNG phù hợp evidence policy. Asset fixture đã retired được giữ nguyên; verifier chọn asset khác còn dùng được trong cùng phòng, không sửa trạng thái catalog để ép test qua.

Đã đạt trên demo riêng: connection integration; G01 với catalog nhỏ; SIU seed 107 phòng rồi seed lặp hai lần với fingerprint không đổi; G01 pack v1 và pack v3 trên catalog SIU (mỗi lượt 9 check). Báo cáo trong clone: `test-results/core-connection-integration.json`, `test-results/g01-connected-v1-siu.json`, `test-results/g01-connected-v3-siu.json`, `.local/siu-repeat-report/verification.json`. Các lượt này chạy trước commit kiểm chứng, có dirty state và runtime revision riêng; không coi chúng là release gate cho commit clean về sau.

Kiểm tĩnh: typecheck hai app đạt; app tests có 73 pass, 5 skip, không fail; script tests 50 pass; test tập trung catalog/seed 6 pass. `pnpm typecheck` bị lỗi launcher không tìm được pnpm trong subprocess; chạy trực tiếp `pnpm.cmd -r typecheck` đạt.

Để đáp ứng backup yêu cầu source clean và image cùng SHA, đã commit **chỉ trong clone demo** thành `4f6e32c17cc915ffc7f287fd6eaa9a7ef6f0272d` và rebuild SchoolOps. Repo gốc vẫn giữ thay đổi chưa commit. Recovery trên cặp riêng đạt cả 5 check: engine outage/replay đúng một lần; snapshot cặp nhất quán và mã hóa; restore database/file fingerprint; đăng nhập và ACL G03, byte evidence, tiếp tục G01 tới đóng; nguồn mở lại vẫn giữ nguyên case đang dở. Report: `D:/PMNM/continuity-demo/schoolops/test-results/pair-recovery-integration.json` và `pair-restore-report.json` cùng thư mục.

Recovery dùng fixture archive G02 rỗng kèm SHA-256 tính từ file; không phải bằng chứng di trú G02 legacy. Snapshot mã hóa, file hash và key riêng ở `.local` của clone demo; các project recovery đã dừng nhưng giữ volume/checkouts để kiểm lại. Cặp nguồn demo đã mở lại trên 19095/19185/19096; SIU gốc trên 3001/18927/18917 vẫn chạy. Restore giữ issuer/cổng demo nguồn theo runbook, đồng thời dùng project/network/volume mới, không ghi đè nguồn.

Sau recovery, chạy lại connection (3 check), G01 v3 (9 check) và seed lặp (2 lần) trên source clean `4f6e32c17cc915ffc7f287fd6eaa9a7ef6f0272d`: đều đạt, runtime label khớp SHA. Bản sao report an toàn nằm ở `test-results/continuity/` của repo gốc (Git ignore), gồm connection, G01 clean, G01 v1 trước commit, seed lặp clean, recovery và restore. Mật khẩu demo để đăng nhập 19096 nằm trong `.env` của **clone demo SchoolOps**, không phải `.env` mới tạo ở repo gốc. Không commit hoặc chép key backup vào report.

### Đối chiếu roadmap sau kiểm chứng restore

Source hiện có SLA theo ca/ngày nghỉ, response/resolution deadline, policy revision ghim vào case, lý do tạm dừng và reminder chống trùng (`facility-sla.ts`, `FacilitySlaSettings.tsx`, `FacilityFacts.tsx`). Múi giờ đang cố định UTC+7, chưa là tùy chọn IANA. Không cần xây lại lịch SLA; hướng mở rộng hẹp là cấu hình múi giờ kèm kiểm tương thích lịch sử.

Thông báo in-app G03 đã có: sự kiện tạo notification với unique `(event_id, recipient_id)` và `ON CONFLICT DO NOTHING`; endpoint lọc người nhận và ACL case; nội dung thông báo chung không lộ chi tiết. Chưa thấy pipeline SMTP/delivery retry/dead-letter trong source API/web đã đọc. Nếu mở rộng, tái sử dụng event hiện tại, bổ sung delivery riêng và giới hạn nội dung cho G03; không tạo hệ notification trùng.

Dashboard/report G01 đã có tổng hợp open/overdue/outcome, thời gian phản hồi/xử lý, rework, recurrence, impact và waiting age, với drill-down theo `caseScopeSql` và `pack_id='g01'`. Báo cáo analytics dùng snapshot read-only nhất quán. Chưa thấy tổng hợp approved-vs-actual cost trong module analytics đã đọc. Không dựng lại dashboard nền; chỉ mở rộng metric thực sự thiếu với cùng ACL. Đối chiếu này là review source, không phải nghiệm thu người dùng hoặc bằng chứng hiệu năng.

Theo yêu cầu đọc `CONG-NGHE-THAM-KHAO-OLP-PMNM-2026.md`, đã đồng bộ phần tư vấn của tài liệu đó và `HUONG-PHAT-TRIEN-KHA-THI.md` ngoài repo. Thứ tự mới: review/CI nền đã kiểm → notification G01 từ event đến inbox (delivery riêng, không thay workflow outbox) → observability tối thiểu → metric nghiệp vụ còn thiếu → QR/PWA theo thử vai trò. Roadmap có test crash/lease/retry/ACL/redrive và rollback; SMTP không cam kết exactly-once. Đây là tư vấn thiết kế, chưa triển khai feature hoặc thêm dependency trong lượt này.
