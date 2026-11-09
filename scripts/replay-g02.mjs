// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { pathToFileURL } from "node:url";
export async function replay() {
  throw Error(
    "PACK_RETIRED: G02 đã ngừng hoạt động trong SchoolOps. Dùng gói lưu trữ ngoại tuyến để đối soát lịch sử.",
  );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await replay();
