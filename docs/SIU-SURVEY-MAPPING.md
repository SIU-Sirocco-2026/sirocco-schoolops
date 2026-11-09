# Đối chiếu khảo sát SIU trước khi nhập danh mục

Bản đồ SIU Thảo Điền dùng để đối chiếu tên và địa chỉ của sáu địa điểm. Bảng khảo sát cung cấp tầng, công năng và số phòng ở các ô có ghi rõ. Trên SchoolOps, mục **Bản đồ & khảo sát** dẫn tới ô gốc và giữ những số liệu chưa ghi ở trạng thái chưa biết. [Bảng khảo sát do người dùng cung cấp](https://docs.google.com/spreadsheets/d/1HZKsRf0zyd1d8sEgu3ClmGtqKlcWwXlfbM117Rbq2qg/edit?gid=0#gid=0)

| Cơ sở trên bản đồ | Địa chỉ | Mục tầng trong bảng | Việc cần đối chiếu |
| --- | --- | ---: | --- |
| Lewis | 8C Tống Hữu Định | 7 | Mã phòng theo tầng, nhất là nơi bảng chỉ ghi số lượng |
| Eliot | 7, 9 Tống Hữu Định | 4 | Mã phòng ở tầng M và các phòng có cùng công năng |
| McCarthy | 10 Tống Hữu Định | 5 | Mã phòng từng tầng |
| Fleming | 16 Tống Hữu Định | 7 | Tầng thượng chưa ghi số phòng |
| Đông A | 18 Tống Hữu Định | 7 | Các tầng chưa có số phòng, sàn khởi nghiệp giữ như ghi chú |
| SIU Graduate School | 11 Tống Hữu Định | Chưa liệt kê | Ô C11 chỉ ghi hai tầng. Xác minh danh sách tầng và mã phòng tại chỗ |

## Nhập thử

1. Chọn một tòa và vài phòng đã xác minh tại chỗ. Giữ bảng đối chiếu nội bộ gồm tòa, ô khảo sát, tên/mã thực tế, ngày và người kiểm tra. Dùng mã hồ sơ danh mục hiện có khi xác nhận đó là cùng một phòng. Các mã và hồ sơ `SIU-REF-*` thuộc bộ dữ liệu giả lập.
2. Tạo CSV UTF-8 với dòng đầu `building,roomId,roomName,assetId,assetName`. Điền tòa, mã phòng và tên phòng đã xác nhận. Điền cả mã lẫn tên thiết bị khi đủ dữ liệu. Nếu đang nhập phòng riêng, để trống hai cột thiết bị. Giữ các mục còn thiếu trong bảng đối chiếu để xác minh tiếp.
3. Vào **Công cụ kiểm tra → Cấu hình tiếp nhận cơ sở vật chất → Danh mục** bằng tài khoản quản trị. Chọn tệp và xem danh sách cùng số mã đã tồn tại. Nếu preview phát hiện thiết bị thuộc phòng khác hoặc có dòng trùng, đối chiếu lại nguồn và tạo preview mới.
4. Áp dụng từ đúng preview đã đọc. Hệ thống đối chiếu trạng thái danh mục tại thời điểm lưu và ghi người thực hiện cùng dữ liệu trước và sau. Tình trạng hạn chế sử dụng phát sinh từ xác nhận riêng của điều phối, qua hồ sơ G01.
