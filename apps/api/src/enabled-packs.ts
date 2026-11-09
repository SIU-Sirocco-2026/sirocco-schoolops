// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
export const packIds = ["g01", "g02", "g03"] as const;
export const operationalPackIds = ["g01", "g03"] as const;
// Historical IDs remain valid for migration, never for runtime activation.
export type PackId = (typeof packIds)[number];

export function enabledPacks(
  value = process.env.SIROCCO_ENABLED_PACKS,
): readonly PackId[] {
  if (value === undefined) return operationalPackIds;
  const selected = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (selected.some((item) => !packIds.includes(item as PackId)))
    throw new Error(
      "SIROCCO_ENABLED_PACKS accepts only g01,g02,g03, or an empty value",
    );
  return operationalPackIds.filter((item) => selected.includes(item));
}
