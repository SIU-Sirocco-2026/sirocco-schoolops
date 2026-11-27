<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sirocco SchoolOps

SchoolOps theo dõi sự cố trong trường từ lúc tiếp nhận đến khi nghiệm thu. Người báo, điều phối viên, kỹ thuật viên và người nghiệm thu cùng làm việc trên một hồ sơ. Đây là ứng dụng minh họa của đội SIU Sirocco tại OLP Phần mềm nguồn mở 2026.

- **G01 · Cơ sở vật chất** — Báo sự cố, giao việc, xử lý và nghiệm thu kèm tệp minh chứng.
- **G03 · An toàn** — Tiếp nhận và xử lý hồ sơ với quyền truy cập giới hạn.
- **Danh mục cơ sở** — Tra cứu tòa nhà, phòng và thiết bị trong môi trường demo SIU.

![Sơ đồ kết nối giữa SchoolOps và Sirocco Core](docs/media/connected-architecture.svg)

SchoolOps giữ giao diện và dữ liệu nghiệp vụ. [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core) cung cấp đăng nhập, workflow và lưu trữ tệp có kiểm dịch qua HTTP. [Kiến trúc](docs/ARCHITECTURE.md) · [Kịch bản demo](docs/DEMO-SCRIPT.md)

## Chạy SIU SchoolOps

**Bản dự thi** dùng [SchoolOps `v0.2.0-rc.9`](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.0-rc.9) với [Core `v0.2.1-rc.2`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.1-rc.2). Lấy gói nguồn và làm theo hướng dẫn trên trang release để cài đúng cặp đã kiểm. Với checkout từ nhánh Git, dùng gói Core chỉ định trong [manifest của checkout](infra/core-dependency.json).

Cần Node.js 22.16.0, pnpm 11.25.0, Git, tar và Docker Compose chạy Linux containers. Trong thư mục SchoolOps, chạy lệnh sau với đường dẫn tới thư mục chứa hai tệp Core đã tải.

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

Mở [SchoolOps](http://localhost:3001) và đăng nhập bằng `reporter` với `DEMO_PASSWORD` trong tệp `.env` vừa sinh. Dùng `pnpm siu:status` để xem phiên bản và `pnpm siu:stop` để dừng demo. [Hướng dẫn cài đầy đủ](docs/INSTALL.md) · [Tài khoản và vai trò](docs/USER-GUIDE.md)

## Tài liệu

- [Kết nối Core](docs/CONNECTED-CORE.md) · [OpenAPI](docs/openapi.yaml) · [Sao lưu và phục hồi](docs/BACKUP-RESTORE.md)
- [Bằng chứng kiểm thử](docs/verification/EVIDENCE.md) · [Lịch sử thay đổi](CHANGELOG.md) · [Các bản phát hành](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases)
- [Đóng góp](CONTRIBUTING.md) · [Báo lỗi](https://github.com/SIU-Sirocco-2026/sirocco-schoolops/issues) · [Báo vấn đề bảo mật](SECURITY.md)

Mã dự án dùng [Apache-2.0](LICENSE). Xem [NOTICE](NOTICE), [giấy phép phụ thuộc](THIRD_PARTY_NOTICES.md) và [nguồn gốc tư liệu](docs/PROVENANCE.md).
