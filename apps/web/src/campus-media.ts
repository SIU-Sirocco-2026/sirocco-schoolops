// SPDX-License-Identifier: Apache-2.0

export type CatalogPhoto = { src: string; source: string; label?: string };

export const siuClassroomSource =
  "https://siu.edu.vn/trung-tam-mo-phong-ke-toan-siu-giai-phap-dao-tao-thuc-te/";

const classroomPhotos: [CatalogPhoto, CatalogPhoto] = [
  {
    src: "/brand/catalog/siu-classroom.jpg",
    source: siuClassroomSource,
    label: "Ảnh SIU · minh họa",
  },
  {
    src: "/brand/catalog/siu-classroom-design.jpg",
    source: siuClassroomSource,
    label: "Phối cảnh SIU · minh họa",
  },
];

export function siuClassroomPhoto(code?: string) {
  // Keep the illustration stable when the catalog is filtered.
  const evenRoom = /[02468]$/.test(code ?? "");
  return classroomPhotos[evenRoom ? 1 : 0];
}

export const devicePhotos: Readonly<Partial<Record<string, CatalogPhoto>>> = {
  PROJECTOR: {
    src: "/brand/catalog/projector.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Epson_EB-U04-5358.jpg",
  },
  AC: {
    src: "/brand/catalog/ac.jpg",
    source:
      "https://commons.wikimedia.org/wiki/File:CARRIER_AIR_CONDITIONER_INDOOR_UNIT_(2).jpg",
  },
  PC: {
    src: "/brand/catalog/pc.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Monitor_PC.jpg",
  },
  LIGHT: {
    src: "/brand/catalog/light.jpg",
    source:
      "https://commons.wikimedia.org/wiki/File:LED_T-bar_ceiling_light.JPG",
  },
  AUDIO: {
    src: "/brand/catalog/audio.jpg",
    source:
      "https://commons.wikimedia.org/wiki/File:Samson_Resolve_SE6_(8645381366).jpg",
  },
  NETWORK: {
    src: "/brand/catalog/network.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Ubiquiti_Unifi_AP.jpg",
  },
  SAFETY: {
    src: "/brand/catalog/safety.jpg",
    source:
      "https://commons.wikimedia.org/wiki/File:Fire_detector_and_alarm.jpg",
  },
  BENCH: {
    src: "/brand/catalog/bench.jpg",
    source: "https://commons.wikimedia.org/wiki/File:Electronics_workbench.jpg",
  },
};
