<!-- SPDX-License-Identifier: Apache-2.0 -->

# Giấy phép dữ liệu và tư liệu (DATA LICENSE) — Sirocco SchoolOps

Tài liệu này quy định giấy phép áp dụng cho **dữ liệu mẫu, dữ liệu tham chiếu và tài nguyên hình ảnh** lưu trong kho `sirocco-schoolops`.

- **Mã nguồn phần mềm và tài liệu kỹ thuật gốc** áp dụng giấy phép **Apache-2.0** tại [LICENSE](LICENSE) và [NOTICE](NOTICE).
- **Dữ liệu và hình ảnh** được chia thành ba nhóm pháp lý rõ ràng bên dưới để tránh trộn lẫn dữ liệu mở với nhận diện thương hiệu của nhà trường hoặc tài nguyên bên thứ ba.

## 1. Dữ liệu mô phỏng, kịch bản và gói nghiệp vụ tự tạo (`CC-BY-4.0`)

Các tệp dữ liệu cấu trúc do đội SIU Sirocco biên soạn để khởi tạo, mô phỏng và kiểm thử quy trình vận hành được phát hành theo **Creative Commons Attribution 4.0 International (`CC-BY-4.0`)**:

- Toàn văn giấy phép: [LICENSES/CC-BY-4.0.txt](LICENSES/CC-BY-4.0.txt) · https://creativecommons.org/licenses/by/4.0/
- Phạm vi áp dụng:
  - Kịch bản mô phỏng đại học: [packs/demo/university-scenarios.json](packs/demo/university-scenarios.json).
  - Bộ dữ liệu phát lại cảm biến PM2.5 xác định: [connectors/environment/replay.json](connectors/environment/replay.json).
  - Lược đồ, nhãn, chính sách minh chứng và dữ liệu khởi tạo mẫu (`manifest.json`, `schema.json`, `labels.json`, `evidence-policy.json`, `seed.json`) trong `packs/g01/`, `packs/g03/`, `apps/api/test/fixtures/retired-g02/` và [scripts/test/fixtures/g02-empty-archive.json](scripts/test/fixtures/g02-empty-archive.json).

**Ghi công khi tái sử dụng dữ liệu nhóm 1:**

> Dữ liệu mô phỏng của dự án Sirocco SchoolOps — Đội SIU Sirocco  
> https://github.com/SIU-Sirocco-2026/sirocco-schoolops  
> Cấp phép dữ liệu: CC BY 4.0

**Nguồn tham khảo lược đồ bên ngoài:** [packs/demo/university-scenarios.json](packs/demo/university-scenarios.json) ghi rõ hai bộ dữ liệu công khai được tham khảo ở mức lược đồ/tình huống (không sao chép dòng dữ liệu gốc):

- *Facility Management Unified Classification Database v1* (`FMUCD`, `https://doi.org/10.17632/cb8d2nsjss.1`, `CC BY 4.0`, Ashish Kumar Pampana, Soojin Yoon, Theodore Weidner).
- *Incident management process enriched event log* (`UCI`, `https://doi.org/10.24432/C57S4H`, `CC BY 4.0`, Claudio Amaral, Marcelo Fantinato, Sarajane Peres).

## 2. Dữ liệu tham chiếu cơ sở và danh mục 67 phòng SIU (`LicenseRef-SIU-Academic-Reference`)

Nhóm tệp sau lưu bối cảnh cơ sở thực tế dùng cho trình diễn học thuật của Trường Đại học Tư thục Quốc tế Sài Gòn (SIU):

- [data/institutions/siu.json](data/institutions/siu.json)
- [data/institutions/siu-rooms.import.csv](data/institutions/siu-rooms.import.csv), [data/institutions/siu-rooms.import.json](data/institutions/siu-rooms.import.json), [data/institutions/siu-rooms.source.json](data/institutions/siu-rooms.source.json), [data/institutions/siu-rooms.quality.json](data/institutions/siu-rooms.quality.json)
- [data/surveys/room.txt](data/surveys/room.txt), [data/surveys/siu-campus-2026-11-06.csv](data/surveys/siu-campus-2026-11-06.csv), [apps/web/public/data/room.txt](apps/web/public/data/room.txt)

Điều khoản và giới hạn phạm vi:

- Thông tin cơ sở và danh mục 67 phòng được tổng hợp từ nguồn công khai của SIU và đối chiếu phục vụ học thuật theo mô tả tại [data/institutions/siu-rooms.README.md](data/institutions/siu-rooms.README.md), [docs/SIU-REFERENCE.md](docs/SIU-REFERENCE.md) và [docs/SIU-SURVEY-MAPPING.md](docs/SIU-SURVEY-MAPPING.md).
- Ngày `02/12/2026`, Khoa Kỹ thuật & Khoa học Máy tính — SIU (đại diện ký: **GS. TS Trần Công Hùng**) đã ký **Giấy xác nhận sử dụng hình ảnh và dữ liệu tham chiếu** cho đội SIU Sirocco hiển thị các tư liệu trên cho mục đích học thuật, dự thi OLP Phần mềm nguồn mở 2026 và lưu trữ minh họa phi thương mại (xem [LICENSES/LicenseRef-SIU-Academic-Reference.txt](LICENSES/LicenseRef-SIU-Academic-Reference.txt) và [apps/web/public/brand/SIU-ASSETS.md](apps/web/public/brand/SIU-ASSETS.md)).
- Các bản ghi tài khoản, 536 thiết bị, hồ sơ sự cố G01 và hồ sơ an toàn G03 trong môi trường chạy thử là dữ liệu mô phỏng, không phải hồ sơ vận hành hoặc kiểm kê thật của SIU.
- Các tổ chức/bên thứ ba triển khai lại SchoolOps cho đơn vị của mình cần thay thế danh mục tham chiếu SIU bằng dữ liệu cơ sở riêng thông qua cổng nhập CSV hoặc cấu hình danh mục.

## 3. Tài nguyên nhận diện và hình ảnh

| Nhóm tài nguyên | Đường dẫn | Giấy phép / quyền sở hữu | Tài liệu đối chiếu |
| --- | --- | --- | --- |
| Logo, con dấu, ảnh tòa nhà, phòng học mẫu và bản đồ SIU | `apps/web/public/brand/siu-*`, `apps/web/public/brand/halls/`, `apps/web/public/brand/catalog/siu-classroom*.jpg` | `© SIU` (`LicenseRef-SIU-Academic-Reference`), loại trừ khỏi `Apache-2.0` theo Điều 6 (Trademarks) trong [NOTICE](NOTICE). Bên thứ ba phân phối lại mã nguồn phải gỡ bỏ toàn bộ nhận diện SIU. | [SIU-ASSETS.md](apps/web/public/brand/SIU-ASSETS.md) |
| 8 ảnh minh họa nhóm thiết bị từ Wikimedia Commons | `apps/web/public/brand/catalog/` (`ac.jpg`, `projector.jpg`, `light.jpg`, `safety.jpg`, `pc.jpg`, `network.jpg`, `audio.jpg`, `bench.jpg`) | Giữ nguyên tác giả và giấy phép gốc (`CC-BY-SA-4.0`, `CC-BY-3.0`, `CC-BY-2.0`, `CC-BY-SA-2.0`, `CC0-1.0`), toàn văn tương ứng lưu tại thư mục `LICENSES/`. | [CREDITS.md](apps/web/public/brand/catalog/CREDITS.md) |
| Biểu trưng SchoolOps, sơ đồ và ảnh chụp minh họa do đội tạo | `apps/web/public/brand/schoolops-mark.png`, `infra/keycloak/themes/schoolops/login/resources/img/schoolops-mark.png`, `docs/media/` | `Apache-2.0` ([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)); ảnh chụp giao diện có hiển thị nhãn hiệu SIU tuân thủ cùng điều kiện nhận diện nêu tại [SIU-ASSETS.md](apps/web/public/brand/SIU-ASSETS.md). | [UI-REFERENCES.md](docs/UI-REFERENCES.md) · [PROVENANCE.md](docs/PROVENANCE.md) |

## 4. Quyền riêng tư và miễn trừ trách nhiệm

- Kho mã nguồn không chứa dữ liệu cá nhân thật, thông tin sinh viên/giảng viên thật hoặc hồ sơ sự cố thật.
- Toàn bộ dữ liệu mẫu và dữ liệu tham chiếu được cung cấp nguyên trạng ("AS IS"), không kèm bảo đảm về tính đầy đủ cho vận hành thực tế. Chi tiết ánh xạ giấy phép theo từng đường dẫn được ghi tại [REUSE.toml](REUSE.toml).
