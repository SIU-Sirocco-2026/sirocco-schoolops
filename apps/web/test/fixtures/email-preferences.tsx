// SPDX-License-Identifier: Apache-2.0
import React from "react";
import { createRoot } from "react-dom/client";
import { EmailPreferences } from "../../src/EmailPreferences.js";
import { ApiError } from "../../src/http.js";
const role = new URLSearchParams(location.search).get("role");
let saved = { email: "", optedIn: false, revision: 0, emailSupported: role === "reporter" || role === "technician" };
let conflict = false;
let denied = false;
Object.assign(window, { conflict: () => { conflict = true; }, deny: () => { denied = true; } });
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (path !== "/api/me/email-preferences") throw Error("Unexpected request");
  if (denied) throw new ApiError("Quyền truy cập đã thay đổi", 403);
  if (init?.method === "PUT") {
    if (conflict) { conflict = false; saved.revision++; throw new ApiError("Địa chỉ đã thay đổi. Tải lại trước khi lưu.", 409); }
    const input = JSON.parse(String(init.body));
    if (input.revision !== saved.revision) throw Error("Unexpected revision");
    saved = { ...saved, ...input, revision: saved.revision + 1 };
  }
  return { ...saved } as T;
}
createRoot(document.getElementById("root")!).render(<EmailPreferences request={request} />);
