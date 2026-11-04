# Đóng gói ứng viên hai repo

Hai lệnh này chuẩn bị và kiểm bản bàn giao của đúng cặp source trong `infra/core-dependency.json`. Chạy trên hai checkout sạch đã dựng theo [CONNECTED-CORE](CONNECTED-CORE.md), với biến Core/project/origin đã đặt. Dùng môi trường thử riêng; bước kiểm archive tạm dừng cặp nguồn và mở lại sau khi thử.

## Bằng chứng bắt buộc

Core cần report 7 nhóm Foundation, dependency audit và legal inventory/SBOM/notices. SchoolOps cần connection, G02 history, phase4, module switch, recovery có archive G02, browser đầy đủ, source audit, dependency audit và legal inventory. Tất cả phải cùng SHA/version/lockfile hiện tại; report restore phải ghi cả hai source và chứng minh giữ dữ liệu/tệp/quyền cùng việc tiếp tục hồ sơ.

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

Lệnh đầu từ chối report sai source, thiếu nhóm, runtime không khớp, audit chưa đủ hoặc tệp Core sai integrity. Output mặc định `test-results/release-pair/<version>` phải chưa tồn tại. Muốn tạo lại, dùng `--output` trỏ thư mục mới và truyền cùng giá trị cho lệnh kiểm; giữ ứng viên cũ để truy vết.

## Kiểm từ chính archive

Lệnh thứ hai kiểm checksum, giải nén hai archive vào thư mục tạm riêng không có `.git`, đặt đúng Core tarball rồi frozen install. Nó dừng app nguồn trước Core để nhường ba cổng, dựng hai project mới bằng cấu hình sinh mới, kiểm readiness/source/version của cả hai phía, đăng nhập và hoàn thành G01 với bằng chứng sạch/đúng byte.

Trong `finally`, bộ kiểm dừng hai project thử và mở lại cặp nguồn theo thứ tự Core trước app. Không xóa volume, image hoặc workspace thử. Báo cáo chỉ được ghi đạt sau khi cặp nguồn trở lại. Khi Docker hỏng, giữ trạng thái chưa đạt và đọc log; không dùng kết quả startup từ Git thay cho archive.

## Bộ bàn giao

Output gồm hai source `.tar.gz` có `SOURCE-REVISION`, Core tarball, hai SBOM/inventory/notices, release notes, hướng dẫn `START-HERE.md`, bằng chứng, manifest và `SHA256SUMS`. Source không chứa `.env`, cấu hình sinh ra, assistant rules, snapshot backup, browser trace hoặc dependency cài sẵn.

Manifest bắt đầu với `archiveInstall: pending`; chỉ bộ kiểm thành công mới chuyển sang `passed` và thêm report/checksum. `userAcceptance` và `independentReview` vẫn ghi `pending`. Không đổi thành đã nghiệm thu bằng kết quả kỹ thuật. [CI connected](../.github/workflows/connected.yml) thực hiện cả hai lệnh và chỉ upload artifact bàn giao riêng khi chúng đạt.

`release:prepare` và workflow Foundation cũ còn tạo ứng viên chế độ `standalone`; manifest ghi rõ chế độ đó. Dùng bộ `connected-two-repo-release-candidate` cho topology hai repo. Giữ tag/asset lịch sử và đối chiếu SHA trước khi phát hành mới.
