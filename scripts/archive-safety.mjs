// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { run } from "./ops-lib.mjs";

export function safeEntries(names) {
  for (const name of names)
    if (
      name.startsWith("/") ||
      name.includes("\\") ||
      /^[A-Za-z]:/.test(name) ||
      name.split("/").includes("..")
    )
      throw new Error("Unsafe archive entry");
}

export function checkArchive(path) {
  const names = run("tar", ["-tf", path]).trim().split(/\r?\n/);
  safeEntries(names);
  if (
    run("tar", ["-tvf", path])
      .trim()
      .split(/\r?\n/)
      .some((line) => !/^[d-]/.test(line))
  )
    throw new Error("Archive contains links or special devices");
}
