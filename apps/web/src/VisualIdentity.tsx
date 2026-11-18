// SPDX-License-Identifier: Apache-2.0
import {
  IconBuildingCommunity,
  IconTool,
  IconShieldLock,
  IconPackage,
  IconRoute,
  IconMessageReport,
  IconUserCheck,
  IconClipboardCheck,
  IconSettings,
  IconHistory,
} from "@tabler/icons-react";
import type { View } from "./workspace-state.js";

const modules = {
  g01: IconTool,
  retired: IconHistory,
  safety: IconShieldLock,
  campus: IconBuildingCommunity,
  packs: IconPackage,
  foundation: IconRoute,
  operations: IconSettings,
};

export function ModuleEmblem({
  view,
  small = false,
}: {
  view: View;
  small?: boolean;
}) {
  const Icon = modules[view];
  return (
    <span
      className={`module-emblem ${small ? "module-emblem-small" : ""}`}
      data-module={view}
      aria-hidden="true"
    >
      <svg className="emblem-frame" viewBox="0 0 56 56" fill="none">
        <path d="M8 18V12a4 4 0 0 1 4-4h6M38 8h6a4 4 0 0 1 4 4v6M48 38v6a4 4 0 0 1-4 4h-6M18 48h-6a4 4 0 0 1-4-4v-6" />
      </svg>
      <Icon size={small ? 22 : 28} stroke={1.65} />
    </span>
  );
}

const roleIcons = {
  coordinator: IconRoute,
  technician: IconTool,
  approver: IconClipboardCheck,
  reporter: IconMessageReport,
  safety_officer: IconShieldLock,
  safety_reporter: IconShieldLock,
  admin: IconSettings,
};
export function RoleAvatar({
  name,
  roles,
  compact = false,
}: {
  name: string;
  roles: string[];
  compact?: boolean;
}) {
  const role = roles.find((item) => item in roleIcons) as
    | keyof typeof roleIcons
    | undefined;
  const Icon = role ? roleIcons[role] : IconUserCheck;
  const words = name.normalize("NFC").trim().split(/\s+/);
  const initials = (
    (words[0]?.[0] || "S") + (words.length > 1 ? words.at(-1)?.[0] || "" : "")
  ).toLocaleUpperCase("vi");
  return (
    <span
      className={`role-avatar ${compact ? "role-avatar-compact" : ""}`}
      data-role={role}
      aria-hidden="true"
    >
      <span>{initials}</span>
      <i>
        <Icon size={compact ? 11 : 13} stroke={1.8} />
      </i>
    </span>
  );
}
