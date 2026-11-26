// SPDX-License-Identifier: Apache-2.0
import { useSyncExternalStore } from "react";
import { initializeWorkspaceHistory, navigateWithGuard } from "../unsaved.js";

export const adminViews = ["admin-overview", "admin-operations", "admin-email", "admin-packs", "admin-catalog", "admin-accounts"] as const;
export type AdminView = (typeof adminViews)[number];
const eventName = "schoolops:admin-navigation";
export function parseAdminView(search: string): AdminView {
  const view = new URLSearchParams(search).get("view");
  return adminViews.includes(view as AdminView) ? view as AdminView : "admin-overview";
}
export function navigateAdmin(view: AdminView, replace = false) {
  const url = new URL(window.location.href);
  // Admin URLs carry navigation only, never case IDs or recipient data.
  url.search = new URLSearchParams({ view }).toString();
  url.hash = "";
  if (url.href === window.location.href) return true;
  if (!navigateWithGuard(url, replace)) return false;
  window.dispatchEvent(new Event(eventName));
  return true;
}
function subscribe(callback: () => void) {
  initializeWorkspaceHistory();
  window.addEventListener("popstate", callback);
  window.addEventListener(eventName, callback);
  return () => { window.removeEventListener("popstate", callback); window.removeEventListener(eventName, callback); };
}
export function useAdminView() {
  return parseAdminView(useSyncExternalStore(subscribe, () => window.location.search, () => ""));
}
