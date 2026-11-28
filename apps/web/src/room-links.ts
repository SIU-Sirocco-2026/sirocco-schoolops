// SPDX-License-Identifier: Apache-2.0
const roomId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
export function roomReportUrl(origin: string, id: string) {
  const base = new URL(origin);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    !roomId.test(id)
  )
    throw Error("Địa chỉ ứng dụng hoặc mã phòng không hợp lệ.");
  const url = new URL("/", base.origin);
  url.search = new URLSearchParams({
    view: "g01",
    report: "new",
    room: id,
  }).toString();
  return url.href;
}
export function roomReportFromSearch(search: string) {
  const params = new URLSearchParams(search);
  const id = params.get("room");
  return params.get("view") === "g01" &&
    (params.get("report") === "new" || !params.has("report")) &&
    !params.has("case") &&
    id &&
    roomId.test(id)
    ? id
    : null;
}
