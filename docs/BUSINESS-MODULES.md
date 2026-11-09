# Gói nghiệp vụ SchoolOps

G01 và G03 dùng chung API hồ sơ ở `apps/api/src/cases.ts`, UI `CaseWorkspace.tsx`, bằng chứng và outbox. Luật riêng được nạp từ `packs/`. G01 liên kết sự cố với vị trí/tài sản và quá trình sửa chữa; G03 kiểm ACL và nhật ký truy cập theo hồ sơ. Danh mục SIU phục vụ tra cứu cơ sở, phòng và tài sản.

## Bật và tắt ở deployment

`SIROCCO_ENABLED_PACKS` mặc định là `g01,g03`. Chuỗi rỗng tắt hai không gian nghiệp vụ. ID `g02` trong cấu hình cũ được nhận diện rồi loại khỏi tập vận hành; nó không bật lại chức năng quan trắc. ID không thuộc g01/g02/g03 làm API từ chối khởi động.

Đặt biến trong `.env`, rồi chạy `pnpm demo:up:connected` để tái cấu hình cả API và worker. Giao diện đọc `/api/schoolops/config` sau đăng nhập và ẩn mục đã tắt. API gói tắt trả `PACK_DISABLED`; API G02 luôn trả HTTP 410 `PACK_RETIRED`.

Tắt G01/G03 để bảo trì giữ nguyên bảng, hồ sơ, revision và process. Worker tiếp tục đối soát command đã nhận và kiểm dịch tệp đang chờ. Bật lại gói trong cấu hình rồi khởi động lại deployment để tiếp tục. Đây là cơ chế khác với gỡ G02 vĩnh viễn.

`pnpm demo:verify:modules --isolated-demo` kiểm G01/G03 đang bật, tắt cả hai khi Foundation còn phục vụ, thử cấu hình cũ có G02 và khôi phục cấu hình ban đầu trong finally. G02 phải giữ HTTP 410 ở mọi cấu hình. Chạy riêng trên deployment thử vì bài kiểm khởi động lại API/worker và tạo hồ sơ tổng hợp.

## Thêm hoặc nâng gói

Manifest chỉ định version, schema, role/task và evidence policy. Registry kiểm cấu trúc, checksum và đồ thị BPMN thuộc tập hỗ trợ. Phiên bản mới được cài rồi kích hoạt cho hồ sơ mới; hồ sơ đang chạy giữ revision đã ghim. Loại tác vụ hoặc mô hình quyền mới cần adapter và phép kiểm tương ứng trong SchoolOps.

Core cung cấp Identity, workflow, object storage và kiểm dịch qua hợp đồng có phiên bản. Phần nghiệp vụ được phát triển và kiểm trong SchoolOps. Validate/install/activate G02 đều bị chặn trước tác động database/engine. Migration lịch sử và fixture G02 chỉ phục vụ nâng cấp/kiểm thử; xem [runbook retirement](G02-RETIREMENT.md) để đối soát command, bảo toàn dữ liệu và kiểm archive ngoài ứng dụng.
