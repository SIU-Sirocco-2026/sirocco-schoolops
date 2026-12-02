// SPDX-License-Identifier: Apache-2.0
import { adminViews } from "./navigation.js";

// Giữ lối vào không gian tác nghiệp và liên kết hồ sơ cho quản trị viên.
export function adminEntryUrl(roles: readonly string[], search: string): string | null {
  if (!roles.includes("admin")) return null;
  const params = new URLSearchParams(search);
  const view = params.get("view");
  if (params.has("case")) return null;
  const legacyViews: Record<string, string> = {
    operations: "admin-operations",
    packs: "admin-packs",
    campus: "admin-catalog",
  };
  const target = !view ? "admin-overview"
    : adminViews.some((adminView) => adminView === view) ? view
    : Object.hasOwn(legacyViews, view) ? legacyViews[view] : undefined;
  return target ? `/admin.html?view=${target}` : null;
}
