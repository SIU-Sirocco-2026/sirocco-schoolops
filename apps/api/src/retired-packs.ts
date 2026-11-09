// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { HttpError } from "./errors.js";

export function assertPackOperational(id: unknown): void {
  if (id === "g02")
    throw new HttpError(410, "PACK_RETIRED", "Chức năng quan trắc đã ngừng hoạt động trong SchoolOps.");
}
