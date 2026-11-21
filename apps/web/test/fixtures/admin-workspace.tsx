// SPDX-License-Identifier: Apache-2.0
import { createRoot } from "react-dom/client";
import "@tabler/core/dist/css/tabler.min.css";
import "../../src/workspace.css";
import "../../src/g01-workspace.css";
import "../../src/motion.css";
import "../../src/glass-workspace.css";
import "../../src/liquid-campus.css";
import "../../src/siu.css";
import "../../src/operations.css";
import "../../src/visual-system.css";
import "../../src/admin/admin.css";
import { AdminWorkspace } from "../../src/admin/AdminWorkspace.js";
import { decodeResponse } from "../../src/http.js";
const roles = new URLSearchParams(location.search).get("role") === "reporter" ? ["reporter"] : ["admin"];
const request = async <T,>(path: string, init?: RequestInit) => decodeResponse<T>(await fetch(path, init));
createRoot(document.getElementById("root")!).render(<AdminWorkspace request={request} user={{ id: "admin-test", username: "admin", name: "Quản trị SIU", roles }} institution={{ name: "Trường Đại học Quốc tế Sài Gòn", shortName: "SIU", academicYear: "2026–2027", term: "1", timezone: "Asia/Ho_Chi_Minh", revision: 1, dataMode: "reference", branding: { markUrl: "/brand/siu-seal.png" }, counts: { campuses: 1, buildings: 5, rooms: 78, assets: 0 } }} enabledPacks={["g01", "g03"]} logout={() => { window.location.href = "/"; }} />);
