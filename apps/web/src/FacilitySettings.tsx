// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { FacilitySlaSettings, type SlaPolicy } from "./FacilitySlaSettings.js";
import { campusSurveys, surveySource } from "./campus-survey.js";
import { SegmentedControl } from "./SegmentedControl.js";
import { useRef, useState } from "react";
import { useSceneMotion } from "./scene-motion.js";
import { IconBuildingCommunity, IconUsers, IconRoute, IconCalendar } from "@tabler/icons-react";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Route = { roomId: string | null; assetId: string | null; teamId: string };
type CatalogRow = {
  building: string;
  roomId: string;
  roomName: string;
  assetId: string | null;
  assetName: string | null;
};
type Calendar = {
  opensAt: string;
  closesAt: string;
  workdays: number[];
  minutes: { normal: number; high: number; urgent: number };
};
type Settings = {
  routes: Route[];
  teams: {
    id: string;
    name: string;
    members: string[];
    revision: string;
    activeCoordinatorCount?: number;
    openIntakeCount?: number;
  }[];
  eligible: { id: string; name: string; roles: string[] }[];
  revision: string;
  responsePolicy: { config: Calendar; revision: number };
  slaPolicy?: SlaPolicy;
};
type Preview = {
  previewToken: string;
  existingRooms: number;
  existingAssets: number;
  rooms: { id: string; name: string; building: string }[];
  assets: { id: string; name: string; room_id: string }[];
};

function parseCsv(text: string) {
  const lines: string[][] = [];
  const lineStarts: number[] = [];
  let sourceLine = 1,
    recordStart = 1;
  let fields: string[] = [],
    value = "",
    quoted = false,
    quoteEnded = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) sourceLine++;
      if (ch === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
        continue;
      }
      if (ch === '"') {
        quoted = false;
        quoteEnded = true;
        continue;
      }
      value += ch;
      continue;
    }
    if (ch === '"' && !value && !quoteEnded) {
      quoted = true;
      continue;
    }
    if (ch === "," || ch === "\r" || ch === "\n") {
      fields.push(value.trim());
      value = "";
      quoteEnded = false;
      if (ch !== ",") {
        if (fields.some(Boolean)) {
          lines.push(fields);
          lineStarts.push(recordStart);
        }
        fields = [];
        if (ch === "\r" && text[i + 1] === "\n") i++;
        sourceLine++;
        recordStart = sourceLine;
      }
      continue;
    }
    if (quoteEnded || ch === '"') throw new Error("Dấu nháy CSV không hợp lệ.");
    value += ch;
  }
  if (quoted) throw new Error("Thiếu dấu nháy đóng trong CSV.");
  fields.push(value.trim());
  if (fields.some(Boolean)) {
    lines.push(fields);
    lineStarts.push(recordStart);
  }
  const [header, ...rows] = lines;
  if (header?.join(",") !== "building,roomId,roomName,assetId,assetName")
    throw new Error(
      "Dòng đầu cần đúng các cột building,roomId,roomName,assetId,assetName.",
    );
  if (!rows.length || rows.length > 150)
    throw new Error("Nhập từ 1 đến 150 dòng dữ liệu.");
  const errors: string[] = [];
  const columns = [
    "Tòa nhà",
    "Mã phòng",
    "Tên phòng",
    "Mã thiết bị",
    "Tên thiết bị",
  ];
  const limits = [120, 40, 120, 60, 160];
  rows.forEach((row, index) => {
    const line = lineStarts[index + 1];
    if (row.length !== 5) {
      errors.push(`Dòng ${line} cần đủ năm cột.`);
      return;
    }
    row.forEach((value, column) => {
      if (column < 2 && !value)
        errors.push(`Dòng ${line} thiếu ${columns[column]?.toLowerCase()}.`);
      if (value.length > limits[column]!)
        errors.push(
          `Dòng ${line}, ${columns[column]} dài quá ${limits[column]} ký tự.`,
        );
      if (
        (column === 1 || column === 3) &&
        value &&
        !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)
      )
        errors.push(
          `Dòng ${line}, ${columns[column]} chỉ nhận chữ Latin, số, dấu gạch ngang và gạch dưới.`,
        );
    });
    if (Boolean(row[3]) !== Boolean(row[4]))
      errors.push(
        `Dòng ${line} cần cả mã và tên thiết bị, hoặc để trống cả hai.`,
      );
  });
  if (errors.length) throw new Error(errors.join("\n"));
  return rows.map(([building, roomId, roomName, assetId, assetName]) => ({
    building: building!,
    roomId: roomId!,
    roomName: roomName!,
    assetId: assetId || null,
    assetName: assetName || null,
  }));
}

export function FacilitySettings({ request }: { request: Request }) {
  const [section, setSection] = useState<
    "catalog" | "teams" | "routes" | "schedule"
  >("catalog");
  const content = useRef<HTMLDivElement>(null);
  useSceneMotion(content, ["catalog", "teams", "routes", "schedule"].indexOf(section));
  const [settings, setSettings] = useState<Settings | null>(null);
  const [slaReset, setSlaReset] = useState(0);
  const [selectedTeam, setSelectedTeam] = useState("");
  const team = settings?.teams.find(
    (candidate) => candidate.id === selectedTeam,
  );
  const unstaffed = settings?.teams.filter((candidate) =>
    candidate.activeCoordinatorCount === 0 &&
    ((candidate.openIntakeCount ?? 0) > 0 ||
      settings.routes.some((route) => route.teamId === candidate.id)),
  ) ?? [];
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routePreview, setRoutePreview] = useState(false);
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function load() {
    const data = await request<Settings>("/api/g01/routing");
    setSettings(data);
    setSlaReset((n) => n + 1);
    setRoutes(data.routes);
    setRoutePreview(false);
  }
  const post = <T,>(path: string, body: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) });
  return (
    <details
      className="return-action facility-settings"
      onToggle={(event) => {
        if (event.currentTarget.open && !settings && !busy) void run(load);
      }}
    >
      <summary>Cấu hình tiếp nhận cơ sở vật chất</summary>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="message success" role="status">
          {notice}
        </p>
      )}
      {!settings && (
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void run(load)}
        >
          {busy ? "Đang tải…" : "Tải cấu hình"}
        </button>
      )}
      {settings && (
        <>
          <div className="settings-navigation">
            <SegmentedControl
              label="Nhóm cấu hình tiếp nhận"
              value={section}
              options={[
                { value: "catalog", label: "Danh mục", icon: <IconBuildingCommunity size={17} aria-hidden="true" /> },
                { value: "teams", label: "Tổ", icon: <IconUsers size={17} aria-hidden="true" /> },
                { value: "routes", label: "Tuyến", icon: <IconRoute size={17} aria-hidden="true" /> },
                { value: "schedule", label: "Lịch", icon: <IconCalendar size={17} aria-hidden="true" /> },
              ]}
              onChange={setSection}
            />
          </div>
          <div className="settings-content" ref={content}>
          <section
            className="settings-section"
            hidden={section !== "catalog"}
            aria-label="Danh mục phòng và thiết bị"
          >
            <h3>Danh mục phòng và thiết bị</h3>
            <details className="report-scope">
              <summary>Đối chiếu phòng với room.txt</summary>
              <p>Danh sách room.txt ghi nhận mã phòng, tên và tầng. Phòng chưa có tên vẫn được nhập theo mã; có thể bổ sung tên sau.</p>
              <ul className="facility-ledger">
                {campusSurveys.map((site) => <li key={site.id}>
                  <strong>{site.name}</strong> · {site.address}
                  <p>{site.note ?? `${site.floors.length} mục tầng trong room.txt`}</p>
                </li>)}
              </ul>
              <p>Đối chiếu mã phòng hiện có trước khi áp dụng. Mã tham chiếu SIU-REF thuộc dữ liệu giả lập. Thiếu mã hoặc tên thiết bị thì để trống cả hai cột thiết bị.</p>
              <a href={surveySource.url} target="_blank" rel="noreferrer">Mở danh sách room.txt</a>
            </details>
            <p>
              Chọn CSV UTF-8 với dòng đầu{" "}
              <code>building,roomId,roomName,assetId,assetName</code>. Để trống
              hai cột thiết bị nếu chỉ nhập phòng.
            </p>
            <label>
              Tệp danh mục
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setPreview(null);
                  setRows([]);
                  if (!file) return;
                  void run(async () => {
                    if (file.size > 64_000)
                      throw new Error("Tệp CSV cần nhỏ hơn 64 KB.");
                    const parsed = parseCsv(await file.text());
                    const result = await post<Preview>(
                      "/api/g01/catalog/import",
                      { rows: parsed },
                    );
                    setRows(parsed);
                    setPreview(result);
                  });
                }}
              />
            </label>
            {preview && (
              <>
                <p>
                  Xem trước {preview.rooms.length} phòng,{" "}
                  {preview.assets.length} thiết bị.
                </p>
                <p>
                  Trùng mã hiện có: {preview.existingRooms} phòng, {preview.existingAssets} thiết bị.
                  Kiểm tra kỹ các mã trước khi áp dụng.
                </p>
                <details>
                  <summary>Các dòng sẽ thêm hoặc cập nhật</summary>
                  <ul>
                    {preview.rooms.map((room) => (
                      <li key={room.id}>
                        {room.building} · {room.id} · {room.name}
                        {preview.assets.filter(
                          (asset) => asset.room_id === room.id,
                        ).length > 0 && (
                          <ul>
                            {preview.assets
                              .filter((asset) => asset.room_id === room.id)
                              .map((asset) => (
                                <li key={asset.id}>
                                  {asset.id} · {asset.name}
                                </li>
                              ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await post("/api/g01/catalog/import", {
                        rows,
                        previewToken: preview.previewToken,
                      });
                      setPreview(null);
                      setRows([]);
                      setNotice("Đã cập nhật danh mục.");
                    })
                  }
                >
                  Áp dụng danh mục
                </button>
              </>
            )}
          </section>
          <section
            className="settings-section"
            hidden={section !== "teams"}
            aria-label="Tổ và thành viên"
          >
            <h3>Tổ và thành viên</h3>
            {unstaffed.length > 0 && (
              <p className="hint">
                <strong>{unstaffed.length} tổ cần bổ sung điều phối viên.</strong>{" "}
                Chọn tổ có nhãn “Thiếu điều phối” để xem số hồ sơ đang mở.
              </p>
            )}
            <label>
              Tổ cần cấu hình
              <select
                value={selectedTeam}
                disabled={busy}
                onChange={(event) => setSelectedTeam(event.target.value)}
              >
                <option value="">Tạo tổ mới</option>
                {settings.teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}{unstaffed.includes(team) ? " · Thiếu điều phối" : ""}
                  </option>
                ))}
              </select>
            </label>
            {team && unstaffed.includes(team) && (
              <p className="message" role="status">
                {team.openIntakeCount ?? 0} hồ sơ đang mở thuộc tổ này. Thêm điều phối viên đang hoạt động và lưu tổ để họ tiếp quản.
              </p>
            )}
            <form
              key={team?.revision ?? "new-team"}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void run(async () => {
                  const saved = await post<{ id: string }>(
                    "/api/g01/routing/teams",
                    {
                      id: team?.id ?? data.get("teamId"),
                      name: data.get("teamName"),
                      members: data.getAll("members"),
                      revision: team?.revision ?? null,
                    },
                  );
                  await load();
                  setSelectedTeam(saved.id);
                  setNotice("Đã lưu tổ và quyền của thành viên.");
                });
              }}
            >
              <fieldset disabled={busy}>
                {!team && (
                  <label>
                    Mã tổ
                    <input
                      name="teamId"
                      required
                      pattern="[a-z][a-z0-9_-]{1,59}"
                    />
                  </label>
                )}
                <label>
                  Tên tổ
                  <input
                    name="teamName"
                    required
                    minLength={2}
                    maxLength={120}
                    defaultValue={team?.name || ""}
                  />
                </label>
                <label>
                  Điều phối viên và kỹ thuật viên
                  <select
                    name="members"
                    multiple
                    size={Math.min(6, Math.max(2, settings.eligible.length))}
                    defaultValue={team?.members || []}
                  >
                    {settings.eligible.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name} ·{" "}
                        {person.roles.includes("coordinator")
                          ? "Điều phối"
                          : "Kỹ thuật"}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="button primary">
                  Lưu tổ
                </button>
              </fieldset>
            </form>
          </section>
          <section
            className="settings-section"
            hidden={section !== "routes"}
            aria-label="Tuyến tiếp nhận"
          >
            <h3>Tuyến tiếp nhận</h3>
            <p>
              Tuyến thiết bị được dùng trước tuyến phòng và tuyến mặc định. Mỗi
              tổ nhận hồ sơ theo thành viên có vai trò điều phối.
            </p>
            {routes.map((route, i) => (
              <fieldset key={i} disabled={busy}>
                <legend>Tuyến {i + 1}</legend>
                <label>
                  Mã phòng
                  <input
                    value={route.roomId || ""}
                    placeholder="Để trống cho tuyến mặc định"
                    onChange={(e) => {
                      const value = e.target.value.trim();
                      setRoutes(
                        routes.map((r, index) =>
                          i === index ? { ...r, roomId: value || null } : r,
                        ),
                      );
                      setRoutePreview(false);
                    }}
                  />
                </label>
                <label>
                  Mã thiết bị
                  <input
                    value={route.assetId || ""}
                    onChange={(e) => {
                      const value = e.target.value.trim();
                      setRoutes(
                        routes.map((r, index) =>
                          i === index ? { ...r, assetId: value || null } : r,
                        ),
                      );
                      setRoutePreview(false);
                    }}
                  />
                </label>
                <label>
                  Tổ tiếp nhận
                  <select
                    value={route.teamId}
                    onChange={(e) => {
                      const value = e.target.value;
                      setRoutes(
                        routes.map((r, index) =>
                          i === index ? { ...r, teamId: value } : r,
                        ),
                      );
                      setRoutePreview(false);
                    }}
                  >
                    {settings.teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setRoutes(routes.filter((_, index) => i !== index));
                    setRoutePreview(false);
                  }}
                >
                  Bỏ tuyến {i + 1}
                </button>
              </fieldset>
            ))}
            <div className="action-buttons">
              <button
                type="button"
                className="button secondary"
                disabled={busy || !settings.teams.length}
                onClick={() => {
                  setRoutes([
                    ...routes,
                    {
                      roomId: null,
                      assetId: null,
                      teamId: settings.teams[0]!.id,
                    },
                  ]);
                  setRoutePreview(false);
                }}
              >
                Thêm tuyến
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await post("/api/g01/routing", {
                      revision: settings.revision,
                      routes,
                      preview: true,
                    });
                    setRoutePreview(true);
                    setNotice("Đã kiểm tra các tuyến. Xác nhận để áp dụng.");
                  })
                }
              >
                Kiểm tra tuyến
              </button>
              <button
                type="button"
                className="button primary"
                disabled={busy || !routePreview}
                onClick={() =>
                  void run(async () => {
                    await post("/api/g01/routing", {
                      revision: settings.revision,
                      routes,
                      preview: false,
                    });
                    await load();
                    setNotice("Đã áp dụng tuyến tiếp nhận.");
                  })
                }
              >
                Áp dụng tuyến
              </button>
            </div>
          </section>
          <section
            className="settings-section"
            hidden={section !== "schedule"}
            aria-label="Lịch phản hồi"
          >
            <h3>Lịch phản hồi</h3>
            <p>
              Giờ Việt Nam. Lịch mới áp dụng cho hồ sơ được tạo sau khi lưu.
            </p>
            <form
              key={settings.responsePolicy.revision}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void run(async () => {
                  const config = {
                    opensAt: data.get("opensAt"),
                    closesAt: data.get("closesAt"),
                    workdays: data.getAll("workdays").map(Number),
                    minutes: {
                      normal: Number(data.get("normal")),
                      high: Number(data.get("high")),
                      urgent: Number(data.get("urgent")),
                    },
                  };
                  const responsePolicy = await post<Settings["responsePolicy"]>(
                    "/api/g01/routing/response-policy",
                    { revision: settings.responsePolicy.revision, config },
                  );
                  setSettings({ ...settings, responsePolicy });
                  setNotice("Đã lưu lịch phản hồi.");
                });
              }}
            >
              <fieldset disabled={busy}>
                <label>
                  Giờ bắt đầu
                  <input
                    name="opensAt"
                    type="time"
                    required
                    defaultValue={settings.responsePolicy.config.opensAt}
                  />
                </label>
                <label>
                  Giờ kết thúc
                  <input
                    name="closesAt"
                    type="time"
                    required
                    defaultValue={settings.responsePolicy.config.closesAt}
                  />
                </label>
                <fieldset>
                  <legend>Ngày làm việc</legend>
                  {[
                    "Thứ hai",
                    "Thứ ba",
                    "Thứ tư",
                    "Thứ năm",
                    "Thứ sáu",
                    "Thứ bảy",
                    "Chủ nhật",
                  ].map((day, i) => (
                    <label className="check-filter" key={day}>
                      <input
                        name="workdays"
                        type="checkbox"
                        value={i + 1}
                        defaultChecked={settings.responsePolicy.config.workdays.includes(
                          i + 1,
                        )}
                      />{" "}
                      {day}
                    </label>
                  ))}
                </fieldset>
                {(["normal", "high", "urgent"] as const).map((priority, i) => (
                  <label key={priority}>
                    {["Thông thường", "Cao", "Khẩn"][i]} (phút làm việc)
                    <input
                      name={priority}
                      type="number"
                      min={5}
                      max={2400}
                      required
                      defaultValue={
                        settings.responsePolicy.config.minutes[priority]
                      }
                    />
                  </label>
                ))}
                <button className="button primary" type="submit">
                  Lưu lịch phản hồi
                </button>
              </fieldset>
            </form>
            {settings.slaPolicy && (
              <FacilitySlaSettings key={`${settings.slaPolicy.revision}:${slaReset}`} policy={settings.slaPolicy} busy={busy}
                reload={() => void run(load)}
                save={(policy) => void run(async () => {
                  const slaPolicy = await post<SlaPolicy>("/api/g01/routing/sla-policy", policy);
                  setSettings({ ...settings, slaPolicy });
                  setNotice("Đã lưu lịch SLA đề xuất.");
                })} />
            )}
          </section>
          </div>
        </>
      )}
    </details>
  );
}
