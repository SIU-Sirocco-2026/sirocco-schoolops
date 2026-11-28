# Đóng gói cặp phát hành hai repo

Hai lệnh này chuẩn bị và kiểm bản bàn giao của đúng cặp source trong `infra/core-dependency.json`. Chạy trên hai checkout sạch đã dựng theo [CONNECTED-CORE](CONNECTED-CORE.md), với biến Core/project/origin đã đặt. Dùng môi trường thử riêng; bước kiểm archive tạm dừng cặp nguồn và mở lại sau khi thử.

## Bằng chứng bắt buộc

Core cần báo cáo 7 nhóm kiểm Foundation, dependency audit và legal inventory/SBOM/notices. SchoolOps cần báo cáo kết nối, ngừng G02 trên cài mới và khi nâng cấp từ dữ liệu cũ, kiểm gói, bật/tắt gói, phục hồi cặp, browser đầy đủ, source audit và kiểm phụ thuộc. Dùng archive G02 có dữ liệu với checksum đã đối chiếu riêng cho diễn tập nâng cấp và phục hồi. Báo cáo phải khớp SHA, phiên bản và lockfile. Báo cáo phục hồi ghi cả hai SHA, fingerprint dữ liệu, checksum tệp, kết quả kiểm quyền và việc tiếp tục hồ sơ đang dở. [Kiểm G02 và archive](G02-RETIREMENT.md)

Audit Core bằng tooling của cùng source SchoolOps:

```powershell
pnpm security:audit --project .local/core-checkout
pnpm legal:audit --project .local/core-checkout
```

Sau các bộ kiểm trong CONNECTED-CORE:

```powershell
pnpm release:prepare:pair
pnpm release:verify:pair --isolated-demo
```

Lệnh đầu từ chối report sai source, thiếu nhóm, runtime không khớp, audit chưa đủ hoặc tệp Core sai integrity. Output mặc định `test-results/release-pair/<version>` phải chưa tồn tại. Muốn tạo lại, dùng `--output` trỏ thư mục mới và truyền cùng giá trị cho lệnh kiểm; giữ bản đóng gói cũ để truy vết.

## Kiểm từ chính archive

Lệnh thứ hai kiểm checksum, giải nén hai archive vào thư mục tạm riêng không có `.git`, đặt đúng Core tarball rồi frozen install. Nó dừng app nguồn trước Core để nhường ba cổng, dựng hai project mới bằng cấu hình sinh mới, kiểm readiness/source/version của cả hai phía, đăng nhập và hoàn thành G01 với bằng chứng sạch/đúng byte.

Trong `finally`, bộ kiểm dừng hai project thử và mở lại cặp nguồn theo thứ tự Core trước app. Không xóa volume, image hoặc workspace thử. Báo cáo chỉ được ghi đạt sau khi cặp nguồn trở lại. Khi Docker hỏng, giữ trạng thái chưa đạt và đọc log; không dùng kết quả startup từ Git thay cho archive.

## Bộ bàn giao

Output gồm hai source `.tar.gz` có `SOURCE-REVISION`, Core tarball, hai SBOM/inventory/notices, release notes, hướng dẫn `START-HERE.md`, bằng chứng, manifest và `SHA256SUMS`. Source không chứa `.env`, cấu hình sinh ra, assistant rules, snapshot backup, browser trace hoặc dependency cài sẵn.

Manifest bắt đầu với `archiveInstall: pending`. Sau khi cài và thử thành công, bộ kiểm chuyển sang `passed` rồi thêm báo cáo và checksum. `userAcceptance` và `independentReview` ghi trạng thái theo kết quả từ người thực hiện. [CI connected](../.github/workflows/connected.yml) cung cấp kết quả của môi trường cài mới. Đợt đóng gói chạy thêm kiểm nâng cấp dữ liệu cũ, phục hồi và kiểm cài từ archive theo các bước trên.

`release:prepare` và workflow Foundation cũ còn tạo gói đóng gói chế độ `standalone`; manifest ghi rõ chế độ đó. Dùng bộ `connected-two-repo-release-candidate` cho topology hai repo. Giữ tag/asset lịch sử và đối chiếu SHA trước khi phát hành mới.
