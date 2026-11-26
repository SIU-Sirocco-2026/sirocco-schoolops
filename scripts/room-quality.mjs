// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { suppliedRoomCatalog } from "./siu-room-catalog.mjs";

export function assessRoomQuality(catalog, provenance, policy) {
  const unnamedRooms = catalog.rows
    .filter((room) => room.roomName === room.roomId)
    .map((room) => room.roomId)
    .sort();
  const uncodedVenues = catalog.venues.map((venue) => ({
    building: venue.building,
    floor: venue.floor,
    name: venue.name,
    sourceLine: venue.sourceLine,
  }));
  const sourceLines = catalog.evidence.map((room) => room.sourceLine);
  const findings = [];
  if (provenance.basis !== policy.basis)
    findings.push(
      "Nguồn dữ liệu không còn đúng trạng thái xác minh đã công bố.",
    );
  if (catalog.rows.length < policy.minimumCodedRooms)
    findings.push(
      `Số phòng có mã giảm từ ngưỡng ${policy.minimumCodedRooms} xuống ${catalog.rows.length}.`,
    );
  if (unnamedRooms.length > policy.maximumUnnamedRooms)
    findings.push(
      `Phòng thiếu tên tăng quá ngưỡng ${policy.maximumUnnamedRooms}: ${unnamedRooms.join(", ")}.`,
    );
  if (uncodedVenues.length > policy.maximumUncodedVenues)
    findings.push(
      `Khu vực thiếu mã tăng quá ngưỡng ${policy.maximumUncodedVenues}.`,
    );
  if (!policy.allowGeneratedAssets && provenance.assets.length)
    findings.push("Nguồn phòng không được tự sinh tài sản kiểm kê.");
  if (new Set(sourceLines).size !== sourceLines.length)
    findings.push("Nhiều phòng đang trỏ đến cùng một dòng bằng chứng nguồn.");
  return {
    valid: findings.length === 0,
    basis: provenance.basis,
    source: provenance.source,
    sourceSha256: catalog.sourceSha256,
    codedRooms: catalog.rows.length,
    namedRooms: catalog.rows.length - unnamedRooms.length,
    unnamedRooms,
    uncodedVenues,
    generatedAssets: provenance.assets.length,
    requiresIndependentVerification: provenance.basis.includes(
      "not independently verified",
    ),
    findings,
  };
}

export function roomQualityMarkdown(report) {
  const lines = [
    "# Báo cáo chất lượng danh mục phòng SIU",
    "",
    `- Trạng thái gate: **${report.valid ? "ĐẠT" : "KHÔNG ĐẠT"}**`,
    `- Cơ sở dữ liệu: ${report.basis}`,
    `- SHA-256 nguồn: \`${report.sourceSha256}\``,
    `- Phòng có mã: ${report.codedRooms}`,
    `- Phòng có tên: ${report.namedRooms}`,
    `- Phòng thiếu tên: ${report.unnamedRooms.length}`,
    `- Khu vực thiếu mã: ${report.uncodedVenues.length}`,
    `- Tài sản tự sinh từ nguồn: ${report.generatedAssets}`,
    "",
    "## Phòng cần bổ sung tên",
    "",
    report.unnamedRooms.length
      ? report.unnamedRooms.map((id) => `- ${id}`).join("\n")
      : "Không có.",
    "",
    "## Khu vực cần cấp mã hoặc xác nhận giữ nguyên",
    "",
    report.uncodedVenues.length
      ? report.uncodedVenues
          .map(
            (venue) =>
              `- ${venue.building} · tầng ${venue.floor} · ${venue.name} (dòng ${venue.sourceLine})`,
          )
          .join("\n")
      : "Không có.",
    "",
    "## Kết luận",
    "",
    report.requiresIndependentVerification
      ? "Gate cấu trúc đạt nhưng danh mục vẫn cần người có thẩm quyền SIU xác minh hiện trạng."
      : "Nguồn đã được đánh dấu xác minh độc lập.",
  ];
  if (report.findings.length)
    lines.push(
      "",
      "## Lỗi gate",
      "",
      ...report.findings.map((item) => `- ${item}`),
    );
  return lines.join("\n") + "\n";
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  assert.equal(process.argv.length, 2, "Usage: node scripts/room-quality.mjs");
  const catalog = await suppliedRoomCatalog();
  const provenance = JSON.parse(
    await readFile(
      new URL("../data/institutions/siu-rooms.source.json", import.meta.url),
      "utf8",
    ),
  );
  const policy = JSON.parse(
    await readFile(
      new URL("../data/institutions/siu-rooms.quality.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(provenance.sourceSha256, catalog.sourceSha256);
  const report = assessRoomQuality(catalog, provenance, policy);
  const output = new URL("../test-results/rooms/", import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(
    new URL("data-quality.json", output),
    JSON.stringify(report, null, 2) + "\n",
  );
  await writeFile(
    new URL("data-quality.md", output),
    roomQualityMarkdown(report),
  );
  console.log(JSON.stringify(report));
  assert.ok(report.valid, report.findings.join("\n"));
}
