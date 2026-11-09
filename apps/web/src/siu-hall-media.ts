// SPDX-License-Identifier: Apache-2.0
// SIU media retains its original ownership; see public/brand/SIU-ASSETS.md.
export type HallImage = {
  src: string;
  thumbnail: string;
  caption: string;
  kind: "Ảnh chụp" | "Phối cảnh" | "Minh họa nội thất";
  page: number;
  width: number;
  height: number;
  thumbnailWidth: number;
};
export const siuBrochureUrl =
  "https://file.siu.edu.vn/Brochure/Brochure-2025-ta/BrochureGroupOfAsianInternationalEducation2025.pdf";

const dimensions: Record<string, [number, number]> = {
  "lewis-exterior": [1440, 904],
  "lewis-lobby": [1245, 501],
  "eliot-perspective": [1396, 1075],
  "eliot-pharma": [1440, 923],
  "mccarthy-perspective": [1440, 1259],
  "fleming-exterior": [824, 1101],
  "donga-exterior": [1241, 1412],
  "donga-theatre": [417, 244],
  "donga-library": [479, 242],
};
const image = (
  name: string,
  caption: string,
  kind: HallImage["kind"],
  page: number,
): HallImage => {
  const [width, height] = dimensions[name]!;
  return {
    src: `/brand/halls/${name}.webp`,
    thumbnail: `/brand/halls/${name}-card.webp`,
    caption,
    kind,
    page,
    width,
    height,
    thumbnailWidth: Math.round(
      width * Math.min(1, 560 / Math.max(width, height)),
    ),
  };
};

export const siuHallMedia: Record<string, HallImage[]> = {
  "SIU-LEW": [
    image("lewis-exterior", "Mặt ngoài Lewis Hall", "Ảnh chụp", 55),
    image("lewis-lobby", "Sảnh Lewis Hall", "Ảnh chụp", 55),
  ],
  "SIU-ELI": [
    image("eliot-perspective", "Góc nhìn Eliot Hall", "Phối cảnh", 60),
    image(
      "eliot-pharma",
      "Không gian PharmaSIU trong brochure Eliot Hall",
      "Phối cảnh",
      60,
    ),
  ],
  "SIU-MCC": [
    image("mccarthy-perspective", "Mặt ngoài McCarthy Hall", "Phối cảnh", 58),
  ],
  "SIU-FLE": [
    image("fleming-exterior", "Mặt ngoài Fleming Hall", "Ảnh chụp", 56),
  ],
  "SIU-DOA": [
    image("donga-exterior", "Mặt tiền Đông A Hall", "Ảnh chụp", 57),
    image(
      "donga-theatre",
      "Minh họa không gian nhà hát trong brochure Đông A Hall",
      "Minh họa nội thất",
      57,
    ),
    image(
      "donga-library",
      "Minh họa không gian thư viện trong brochure Đông A Hall",
      "Minh họa nội thất",
      57,
    ),
  ],
};
