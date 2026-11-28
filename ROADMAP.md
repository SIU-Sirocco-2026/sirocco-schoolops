<!-- SPDX-License-Identifier: Apache-2.0 -->

# Lộ trình phát triển Sirocco SchoolOps

Tài liệu tóm tắt các chặng đã triển khai và hướng mở rộng của ứng dụng vận hành trường học **Sirocco SchoolOps**.

## Mốc đã hoàn thành (`v0.1.0` → `v0.2.0`)

- Tách hoàn toàn kho ứng dụng nghiệp vụ khỏi nền tảng [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core), giữ PostgreSQL riêng và ghim phụ thuộc qua [`infra/core-dependency.json`](infra/core-dependency.json).
- Hoàn thiện phân hệ **G01 Cơ sở vật chất v4** 6 bước (hỗ trợ deep link QR phòng học, nhánh trả bổ sung/trả xử lý, kiểm dịch ClamAV và `X-Task-Id` theo vòng).
- Hoàn thiện phân hệ **G03 An toàn hạn chế** cô lập ACL theo từng hồ sơ và ghi `access log` mọi lượt truy cập.
- Tích hợp danh mục tham chiếu SIU (1 cụm cơ sở · 5 tòa nhà · 129 phòng · 537 thiết bị), giao diện Desktop & Mobile (`390×844`) và 55/55 ca kiểm thử Playwright E2E đạt chuẩn.
- Đóng gói bộ sao lưu/khôi phục mã hóa AES-256-GCM giữa hai repo (`backup:pair:create`, `backup:pair:restore`).

## Định hướng tiếp theo

- **Nghiệm thu người dùng cuối trên môi trường thật**: Ghi nhận phản hồi theo từng vai trò (`reporter`, `coordinator`, `technician`, `approver`, `safety`) và hoàn tất checklist [USER-STUDY.md](docs/verification/USER-STUDY.md).
- **Mở rộng thông báo đa kênh**: Kết hợp hộp thư SMTP hiện có với cảnh báo realtime trên web và webhook khi quá hạn SLA.
- **Thống kê bảo trì dự phòng**: Tận dụng dữ liệu sự cố theo phòng/thiết bị để gợi ý lịch bảo trì định kỳ.
