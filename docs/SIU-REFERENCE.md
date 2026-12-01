# SIU: bối cảnh thật, dữ liệu vận hành tham chiếu

Profile hiện hành của môi trường đại học sử dụng **Trường Đại học Tư thục Quốc tế Sài Gòn (SIU)**. Danh tính và địa chỉ tòa nhà lấy từ nguồn SIU; phòng, mã phòng, sức chứa, tài sản, nhân sự và hồ sơ vẫn là dữ liệu giả lập. Không trình bày chúng như hồ sơ SIU cung cấp hoặc nghiệm thu.

## Cơ sở và nguồn

Năm hall nằm trong cụm cơ sở Thảo Điền, đường Tống Hữu Định, phường An Khánh, TP.HCM:

| Hall          | Địa chỉ           | Quy mô dùng trong mô hình | Căn cứ                                                                       |
| ------------- | ----------------- | ------------------------- | ---------------------------------------------------------------------------- |
| Lewis Hall    | 8C Tống Hữu Định  | 8 tầng                    | SIU công bố năm 2026                                                         |
| Eliot Hall    | 7–9 Tống Hữu Định | 5 lầu                     | Số 9 do SIU công bố; số 7 và quy mô 5 lầu theo thông tin/giả định người dùng |
| McCarthy Hall | 10 Tống Hữu Định  | 5 lầu                     | Địa chỉ theo SIU 2026; số lầu giả định                                       |
| Fleming Hall  | 16 Tống Hữu Định  | 8 tầng                    | SIU công bố năm 2026                                                         |
| Đông A Hall   | 18 Tống Hữu Định  | 5 lầu                     | Địa chỉ theo SIU; số lầu giả định                                            |

Nguồn chính:

- [Website chính thức SIU](https://siu.edu.vn/): danh sách cơ sở trong footer và nhận diện trường.
- [Báo cáo tự đánh giá SIU, tháng 5/2026](https://file.siu.edu.vn/Phongban/KhaothivaDBCL/2026/%C4%90H%20TTQT%20SAI%20GON_BCT%C4%90G_CT%C4%90T_%20Luat%20kinh%20te_2026.pdf), trang in 15–16 (trang PDF 18–19): Lewis và Fleming có 8 tầng; McCarthy ở số 10, hoạt động từ năm học 2025–2026. Không dùng thông tin McCarthy số 7 trong brochure 2024 cho profile hiện hành.

Mỗi tầng mô hình bố trí luân phiên 3 và 4 phòng, tổng cộng **107 phòng**; đây không phải bản sao mặt bằng thật. Mã LEW/ELI/MCC/FLE/DOA và số tầng của phòng được tạo để thử luồng định vị. Kể cả khi số tầng tòa đã xác minh, bố trí phòng theo từng tầng vẫn là giả định. Cấu hình và nguồn từng trường dữ liệu nằm trong [siu.json](../data/institutions/siu.json).

> **Cập nhật 30/11/2026:** Danh mục phòng hiển thị mặc định đã chuyển sang **67 phòng SIU đối chiếu** theo `room.txt` và Sổ giáo vụ 2026–2027; các phòng mẫu trước đó được giữ ở trạng thái lưu trữ để bảo toàn lịch sử hồ sơ và tài sản (tổng 130 bản ghi phòng và 536 thiết bị mô phỏng). Xem chi tiết tại [siu-rooms.README.md](../data/institutions/siu-rooms.README.md).

## Nhận diện và giao diện

Logo chữ, dấu SIU và ảnh Lewis lấy nguyên bản từ website SIU, lưu local để tránh phụ thuộc hotlink. Xem [nguồn và quyền sở hữu tài nguyên](../apps/web/public/brand/SIU-ASSETS.md). Không tự vẽ lại hoặc đổi màu logo. Chất liệu kính giữ theo giao diện hiện hữu; màu nhận diện trường dùng cho banner và thao tác chính. Màu trạng thái nghiệp vụ giữ ý nghĩa riêng.

Trang chủ có logo SIU và ảnh Lewis. Mục **Cơ sở & thiết bị** có danh sách năm hall, địa chỉ, nhãn số tầng, ghi chú nguồn, nút mở phòng theo hall và bộ lọc tầng. Nhãn dữ liệu giả lập hiện trong thanh đầu trang và phần giải thích nguồn.

## Chuyển đổi dữ liệu an toàn

Migration 18 chỉ mở rộng schema: branding, nguồn tòa/phòng, trạng thái hoạt động và bảng mã phòng hiển thị. Việc cấu hình SIU là bước riêng, không chạy tự động khi khởi động:

```powershell
node scripts/configure-siu.mjs <university-checkout> <private-output-directory>
node scripts/verify-siu.mjs <university-checkout> <verification-output-directory>
```

Dùng `node scripts/configure-siu.mjs <checkout> <private-output-directory> --isolated-demo` để chọn một project thử local khác. Công cụ kiểm container API thuộc đúng checkout và từ chối profile `live` hoặc bối cảnh ngoài dự kiến. Nếu database mới chưa có danh mục, công cụ nạp danh mục tham chiếu trước rồi áp dụng bối cảnh SIU. Sao lưu database trước khi cấu hình trên stack có dữ liệu. Lần chạy lại cùng batch giữ các thay đổi đã có.

Các phòng cũ giữ ID nội bộ, nhưng có mã hiển thị SIU trong `room_details.code` và `campus_room_aliases`. Không sửa ID hồ sơ, `room_id`/`asset_id` trong hồ sơ, process/task ID hoặc payload lịch sử. Danh mục cũ được thay tên theo mapping có audit; cơ sở/tòa cũ được giữ và đánh dấu không hoạt động. Không xóa tệp, hồ sơ hoặc volume.

11 phòng bổ sung có 55 tài sản tham chiếu; tổng hiện hành là **536 tài sản**. Số sê-ri, nguyên giá, bảo hành và lịch bảo trì không phải kiểm kê thực tế của SIU. Nhân sự là tên giả giữ các subject ID, role và mật khẩu thử trước đây. Tệp bằng chứng cũ giữ nguyên nội dung, kể cả các phiếu ghi bối cảnh tham chiếu trước khi đổi sang SIU.

`siu-configuration.json` ghi lại mapping và batch. Bộ kiểm chứng kiểm tra nguồn/giả định, số phòng từng tầng, khóa liên kết, logo, trang chủ, điều hướng hall/tầng và responsive. Kiểm thử tự động không thay nghiệm thu từ cán bộ SIU.

## Khảo sát cơ sở do người dùng bổ sung ngày 06/11/2026

[Bảng Google Sheets](https://docs.google.com/spreadsheets/d/1HZKsRf0zyd1d8sEgu3ClmGtqKlcWwXlfbM117Rbq2qg/edit?gid=0#gid=0) ghi sáu cơ sở: Lewis, Eliot, McCarthy, Fleming, Đông A và SIU Graduate School. Bản CSV được giữ tại [snapshot khảo sát](../data/surveys/siu-campus-2026-11-06.csv). Ngày 06/11 là ngày đối chiếu bảng; nguồn chưa ghi ngày khảo sát.

Giao diện Home/Campus có mục Bản đồ & khảo sát; chi tiết từng hall có tầng/công năng và ghi chú gốc theo ô. Không tạo thêm số phòng cho dòng chưa ghi số lượng, không suy ra tầng bị thiếu, không tự sinh mã phòng hoặc tài sản từ các mô tả chức năng. Phòng/thiết bị nghiệp vụ và số liệu 107/536 vẫn thuộc danh mục giả lập riêng. SIU Graduate School được ghi nhận 2 tầng theo bảng, địa chỉ 11 Tống Hữu Định theo ảnh; chưa có danh mục phòng/tài sản tương ứng.

Ảnh bản đồ do người dùng cung cấp được lưu nguyên bản tại apps/web/public/brand/siu-thao-dien-map.png, có phóng to và cuộn trong trình xem. Bản đồ ghi Eliot ở 7,9 Tống Hữu Định, có chú thích opening soon/project và các bãi đỗ 49/51 Quốc Hương. Chưa có ngày phát hành ảnh; giao diện giữ chú thích gốc và phân biệt với khảo sát, không suy diễn trạng thái vận hành hiện nay.
