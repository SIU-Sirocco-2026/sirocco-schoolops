// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
// A valid, non-identifying ~1.2 MiB PNG avoids measuring only the tiny smoke-test
// icon. Random RGB data also avoids unrealistic compression/cache benefits.
export function loadEvidencePng() {
  const width = 640,
    height = 640,
    stride = width * 3 + 1,
    raw = randomBytes(stride * height);
  for (let y = 0; y < height; y++) raw[y * stride] = 0;
  const chunk = (type, data) => {
    const name = Buffer.from(type),
      size = Buffer.alloc(4),
      crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([size, name, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
