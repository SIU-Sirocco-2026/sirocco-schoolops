// SPDX-License-Identifier: Apache-2.0
import { adminViews } from "./navigation.js";

// Keep shared workspaces and case links available to admins with operational roles.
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
    : adminViews.includes(view as (typeof adminViews)[number]) ? view
    : legacyViews[view];
  return target ? `/admin.html?view=${target}` : null;
}
