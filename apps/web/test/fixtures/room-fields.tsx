// SPDX-License-Identifier: Apache-2.0
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReportFields } from "../../src/CaseWorkspace.js";
import { sourceRooms } from "../../src/siu-rooms.generated.js";
import "../../src/workspace.css";
function Fixture() {
  const [value, change] = useState({
    title: "",
    roomId: "",
    assetId: "",
    equipmentType: "",
    description: "",
  });
  return (
    <form>
      <button
        type="button"
        onClick={() => change((current) => ({ ...current, roomId: "LEW201" }))}
      >
        Mô phỏng QR LEW201
      </button>
      <ReportFields
        value={value}
        change={change}
        prefix="browser-test"
        disabled={false}
        activeAssetsOnly={true}
        catalog={{
          rooms: [
            ...sourceRooms.map((r) => ({
              id: r.roomId,
              name: r.roomName,
              building: r.building,
              floorLabel: r.floor,
              source: "room.txt",
            })),
            { id: "LEGACY101", name: "Legacy room" },
          ],
          assets: [],
          people: [],
          teams: [],
          canCreate: true,
        }}
      />
      <output data-testid="payload">{JSON.stringify(value)}</output>
    </form>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
