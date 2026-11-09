# Dữ liệu đại học tham chiếu

**Cập nhật:** môi trường đại học hiện dùng [profile SIU](SIU-REFERENCE.md). Bộ An Phú dưới đây là phiên bản tham chiếu trước đó; không dùng số liệu của nó để mô tả cấu hình SIU hiện hành. Với SIU, dùng `configure-siu.mjs` và `verify-siu.mjs` theo tài liệu mới.

SchoolOps có mô hình cơ sở vật chất độc lập với Core. Migration 17 bổ sung hồ sơ trường, cơ sở, tòa nhà, khoa/đơn vị, thông tin phòng, nhóm thiết bị, hồ sơ kiểm kê, lịch bảo trì, hồ sơ nhân sự vận hành và lịch sử cập nhật. Những bảng này nằm trong database của SchoolOps. Workflow, Identity và dịch vụ tệp được sử dụng qua kết nối Core hiện hành.

## Phạm vi sử dụng

**Đại học An Phú là trường giả định.** Danh mục, nguyên giá, số sê-ri, nhân sự và tình huống được tạo để đánh giá phần mềm. Chúng không phải hồ sơ của một trường thật hoặc bằng chứng nghiệm thu người dùng.

Bộ tham chiếu có 2 cơ sở, 8 tòa nhà và 96 phòng với công năng, sức chứa, đơn vị quản lý. Mỗi tài sản có mã kiểm kê, loại, đơn vị quản lý, ngày mua, bảo hành, trạng thái, mức quan trọng và lịch bảo trì. Danh mục cũ được giữ lại; thiết bị chưa có hồ sơ vòng đời hiện rõ trạng thái thiếu dữ liệu và quản trị có thể bổ sung qua giao diện.

20 tình huống G01 gồm sự cố trình chiếu, điều hòa, mạng, chiếu sáng, phòng thí nghiệm và xưởng thực hành. Hồ sơ mới được tạo và chuyển bước qua API/workflow, có tiếp nhận, phân công, chẩn đoán, chờ vật tư và duyệt chi phí. Tệp phiếu tham chiếu ghi rõ nguồn tự tạo, qua dịch vụ lưu trữ và quét trước khi được dùng trong nghiệm thu. Không tạo ảnh hiện trường hay chữ ký giả.

Thời gian audit là thời gian thực của thao tác. Không lùi ngày sự kiện để tạo lịch sử vận hành giả. Khi chạy lại, công cụ giữ nguyên hồ sơ đã tồn tại, kể cả hồ sơ đã được người dùng xử lý sau lần nạp đầu.

## Tra cứu và quản lý

- Mục **Cơ sở & thiết bị** cho phép tìm theo tên, mã kiểm kê, số sê-ri, cơ sở, tòa nhà, loại, tình trạng và hạn bảo trì; danh sách tài sản phân trang tại database.
- Người vận hành cơ sở vật chất được tra cứu. Quản trị được lập hồ sơ kiểm kê và cập nhật tình trạng/lịch bảo trì kèm lý do. Nguyên giá chỉ trả về cho quản trị.
- Cập nhật kiểm tra phiên bản để tránh ghi đè thay đổi đồng thời; database ràng buộc khóa ngoại, mã kiểm kê, số sê-ri, sức chứa, nguyên giá và thứ tự ngày bảo trì.
- Việc sửa lịch bảo trì không tự đánh dấu một hồ sơ công việc là hoàn tất. Hồ sơ sự cố vẫn phải qua workflow và bằng chứng riêng.
- Số liệu trong thanh hành trình là **vị trí bước**, không phải phần trăm công việc đã thực hiện. Nhánh duyệt chi phí nằm trong bước xử lý. Thanh chờ chỉ hoạt động khi đang gửi/xác nhận thao tác.

## Nạp bộ tham chiếu

Công cụ chỉ chấp nhận môi trường kiểm chứng đại học được chỉ định, cổng 18098. Không chạy tự động khi khởi động API và từ chối hồ sơ trường có `data_mode=live`.

Trước khi chạy, sao lưu database SchoolOps; trên Windows dùng công cụ `ensure-docker.ps1` của máy để kiểm tra engine. Sau khi dựng API có migration 17:

```powershell
node scripts/seed-university.mjs <university-checkout> <private-output-directory>
node scripts/verify-campus.mjs <university-checkout> <verification-output-directory>
```

Mật khẩu lấy từ cấu hình local hiện hành, không ghi vào kết quả. Công cụ tạo `reference-result.json` với ID hồ sơ và nguồn dữ liệu. Dữ liệu nhân sự là tên giả gắn vào các tài khoản thử hiện hành; không thay mật khẩu, role hoặc subject ID.

## Hồ sơ kiểm thử trước đây

Chỉ các tiêu đề fixture đã xác định được phân loại vào batch `technical-before-campus-v1`. Hồ sơ đang mở giữ nguyên workflow. Hồ sơ kiểm thử đã đóng được lưu trữ mềm; không xóa hồ sơ, tệp hay sự kiện.

Danh sách và báo cáo mặc định loại nhóm kỹ thuật khỏi số liệu vận hành. Chọn **Hồ sơ kiểm thử / lưu trữ** để tra lại theo quyền hiện hành. Hồ sơ đã lưu trữ chỉ đọc, không nhận thao tác hoặc bằng chứng mới. Việc phân loại không cấp thêm quyền đọc, kể cả cho quản trị kỹ thuật.

Muốn phục hồi một hồ sơ đã phân loại, quản trị database cần đối chiếu ID trong manifest và audit, rồi thực hiện trong transaction:

```sql
UPDATE cases
SET reference_batch_id=NULL, archived_at=NULL, archive_reason=NULL,
    revision=revision+1
WHERE id = '<reviewed-case-uuid>'
  AND reference_batch_id='technical-before-campus-v1';
```

Cần lưu căn cứ phục hồi trong `campus_events`; không sửa hoặc xóa các sự kiện cũ. Cách này không khởi động lại hoặc hoàn thành workflow.

## Thiết kế và nguồn tham khảo

Giao diện là cách thể hiện chất liệu kính trên web, tự viết bằng CSS/React; không phải API Liquid Glass gốc của Apple. Kính tập trung ở điều hướng, bề mặt nội dung giữ độ tương phản để đọc hồ sơ. Có chế độ giảm chuyển động, giảm độ trong suốt và forced colors.

- [Apple: Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/): phân lớp điều hướng/nội dung và nguyên tắc chất liệu.
- [rdev/liquid-glass-react](https://github.com/rdev/liquid-glass-react): đã đối chiếu kỹ thuật và giới hạn trình duyệt; không nhúng mã hoặc thêm dependency.
- [Giấy phép Animate UI](https://github.com/imskyleen/animate-ui/blob/main/LICENSE.md): có điều khoản Commons Clause. Không sao chép component hoặc đưa thư viện vào bản nguồn mở này. Chuyển động hiện tại được tự triển khai.

## Giới hạn của bộ tham chiếu

Mô hình hiện tập trung vào vận hành cơ sở vật chất, môi trường và an toàn; chưa thay thế phần mềm đào tạo, tài chính, kho/mua sắm hoặc quản lý sinh viên. Lịch bảo trì là dữ liệu để tra cứu, chưa tự sinh lệnh bảo trì định kỳ. Các lịch làm việc, thời hạn phản hồi và quy trình phải được cấu hình và thử cùng cán bộ trường khi triển khai thật. Kiểm thử tự động không thay phản hồi của người sử dụng thực tế.
