// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { motionDuration } from "../src/scene-motion.js";

test("motion timing accepts CSS seconds and milliseconds without shortening a transition", () => {
  assert.equal(motionDuration("0.24s"), 240);
  assert.equal(motionDuration("240ms"), 240);
  assert.equal(motionDuration(" .18s "), 180);
  assert.equal(motionDuration("0s"), 0);
  assert.equal(motionDuration(""), 240);
  assert.equal(motionDuration("invalid"), 240);
});
