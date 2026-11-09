# SIU identity assets

These files identify the real institution selected by the user for a local reference scenario. They remain the property of The Saigon International University (SIU); the application's Apache-2.0 license does not grant rights to SIU trademarks, logo or photography. Their inclusion does not imply that SIU has adopted, approved or supplied this application's simulated operational data.

Retrieved from SIU's official website on 2026-11-06:

- `siu-logo.png`: [official wordmark, existing 1024 px web rendition](https://siu.edu.vn/wp-content/uploads/2023/08/logo-dang-ky-ban-quyen-SIU-2023-SUA-TV-9-1024x133.png).
- `siu-seal.png`: [official SIU favicon/seal](https://siu.edu.vn/wp-content/uploads/2022/09/siu-favicon.png).
- `siu-lewis-hall.jpg`: [Lewis Hall photo used in SIU's website menu](https://siu.edu.vn/wp-content/uploads/2023/12/siu-background-menu.jpg). This is a source photo, not a claim about the building's current condition.

Room layouts, equipment records, staff names and work orders in the reference scenario are generated application data, not official SIU records. Public building facts and assumptions are recorded separately in `data/institutions/siu.json`.

## Hall gallery

Files in `halls/` are optimized WebP renditions extracted from the images embedded in SIU's [official 2025 English brochure](https://file.siu.edu.vn/Brochure/Brochure-2025-ta/BrochureGroupOfAsianInternationalEducation2025.pdf), retrieved 2026-11-06. They inherit SIU's original ownership and are excluded from this application's Apache-2.0 grant. `-card.webp` files are smaller renditions of the same source image. No AI image generation or reconstruction was used.

| Asset stem           | PDF page (1-based) | Embedded image xref | Treatment / presentation                                                                    |
| -------------------- | ------------------ | ------------------- | ------------------------------------------------------------------------------------------- |
| lewis-exterior       | 55                 | 1282                | Upper exterior photograph cropped from the source montage, original rectangle 0,0,2038,1280 |
| lewis-lobby          | 55                 | 1284                | Lobby photograph                                                                            |
| fleming-exterior     | 56                 | 1294                | Exterior photograph                                                                         |
| donga-exterior       | 57                 | 1309                | Exterior photograph                                                                         |
| donga-theatre        | 57                 | 1311                | Interior illustration; UI labels it as illustration, not a verified current interior        |
| donga-library        | 57                 | 1313                | Interior illustration; same limitation                                                      |
| mccarthy-perspective | 58                 | 1320                | Architectural perspective; explicitly labeled in the UI                                     |
| eliot-perspective    | 60                 | 1339                | Architectural perspective; explicitly labeled in the UI                                     |
| eliot-pharma         | 60                 | 1335                | Architectural perspective published on the Eliot page; not an operational room record       |

Photo vs. perspective classification is based on visual inspection of the published brochure. Publication does not establish the capture date or current condition. Gallery images are independent from the demo's simulated room layouts and do not assert that the pictured interior exists in a particular generated room.

## Ảnh bản đồ do người dùng cung cấp

- siu-thao-dien-map.png: ảnh người dùng gửi ngày 06/11/2026, lưu nguyên bản. Nguồn chưa ghi ngày phát hành. Giao diện hiển thị toàn bộ ảnh, gồm chú giải và logo, có xem lớn 100–300%. Các địa chỉ và chú thích trên ảnh được phân biệt với bảng khảo sát bổ sung cùng ngày.
