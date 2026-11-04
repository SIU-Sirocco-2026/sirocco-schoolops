# Gói nghiệp vụ SchoolOps

G01, G02 và G03 dùng chung API hồ sơ ở `apps/api/src/cases.ts`, UI `CaseWorkspace.tsx`, cơ chế bằng chứng và outbox. Các luật riêng được nạp từ `packs/`. G02 có nguồn bản tin, chất lượng, episode và vòng đời dữ liệu. G03 có ACL và nhật ký truy cập theo hồ sơ.

## Bật và tắt ở deployment

Biến `SIROCCO_ENABLED_PACKS` chọn gói phục vụ trong một bản SchoolOps. Mặc định là `g01,g02,g03`. Ví dụ `g01,g03` tắt không gian và API G02. Chuỗi rỗng tắt cả ba không gian nghiệp vụ. Giá trị ngoài ba ID được từ chối khi API khởi động.

Đặt biến trong `.env`, rồi chạy `pnpm demo:up:connected` để tái cấu hình API. Giao diện đọc `/api/schoolops/config` sau đăng nhập, ẩn mục đã tắt và hiển thị thông báo khi mở URL của không gian đó. API từ chối mọi đường dẫn của gói tắt với `PACK_DISABLED`.

Việc tắt gói giữ nguyên bảng, hồ sơ, pack revision và process. Worker tiếp tục đối soát command đã nhận và kiểm dịch tệp đang chờ. Người vận hành bật lại ID trong cấu hình và khởi động lại API để tiếp tục thao tác với hồ sơ cũ. Backup cặp vẫn giữ toàn bộ dữ liệu. Cấu hình này hỗ trợ thời gian bảo trì của từng gói, có bước tái khởi động API.

Chạy `pnpm demo:verify:modules --isolated-demo` để kiểm trên deployment thử. Lệnh nạp dữ liệu replay, tắt G02, kiểm UI và API, tạo G01 trong lúc G02 tắt, thử tắt toàn bộ nghiệp vụ rồi bật lại cấu hình ban đầu. Kết quả đối chiếu ID hồ sơ và dữ liệu truy nguyên cũ. Chạy riêng với người thử khác vì API được tái khởi động trong lúc kiểm.

## Thêm hoặc nâng gói

Manifest chỉ định version, schema, role/task và evidence policy. Registry kiểm cấu trúc, checksum và đồ thị BPMN thuộc tập hỗ trợ. Phiên bản mới được cài rồi kích hoạt cho hồ sơ mới. Hồ sơ đang chạy giữ revision đã ghim. Nếu cần loại tác vụ hoặc mô hình quyền mới, triển khai adapter trong SchoolOps và thêm phép kiểm tương ứng.

Core tiếp tục cung cấp Identity, workflow, object storage và kiểm dịch qua cùng hợp đồng. Phần bổ sung nghiệp vụ được phát triển và kiểm trong repo SchoolOps.
