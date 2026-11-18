// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import {
  IconBuildingCommunity,
  IconDevices,
  IconTool,
  IconCalendarDue,
  IconChevronRight,
  IconArrowLeft,
  IconSearch,
  IconCheck,
  IconLoader2,
  IconAlertTriangle,
  IconArchive,
  IconArrowsMaximize,
} from "@tabler/icons-react";
import { AssetMaintenance } from "./AssetMaintenance.js";
import { RoomQr } from "./RoomQr.js";
import { CampusUsage } from "./FacilityUsage.js";
import { HallDirectory } from "./HallDirectory.js";
import { useSceneMotion } from "./scene-motion.js";
import { CatalogPhotoViewer } from "./CatalogPhotoViewer.js";
import {
  devicePhotos,
  siuClassroomPhoto,
  siuClassroomSource,
  type CatalogPhoto,
} from "./campus-media.js";
import { useUnsavedChanges, confirmCaseRefresh } from "./unsaved.js";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export type Institution = {
  name: string;
  shortName: string;
  academicYear: string;
  term: string;
  timezone: string;
  dataMode: "unconfigured" | "reference" | "live";
  revision: number;
  branding?: {
    code?: string;
    logoUrl?: string;
    markUrl?: string;
    website?: string;
    englishName?: string;
    campusLabel?: string;
    dataNotice?: string;
    sources?: { label: string; url: string }[];
  };
  halls?: {
    id: string;
    name: string;
    address: string;
    floors: number;
    roomCount: number;
    provenance: {
      code?: string;
      description?: string;
      floorLabel?: string;
      floorBasis?: string;
      addressNote?: string;
    };
  }[];
  counts: {
    campuses: number;
    buildings: number;
    rooms: number;
    assets: number;
  };
};
type Catalog = {
  sites: { id: string; name: string; address: string }[];
  buildings: {
    id: string;
    campusId: string;
    name: string;
    floors: number;
    address?: string;
  }[];
  units: { id: string; name: string }[];
  categories: { id: string; name: string; serviceIntervalMonths: number }[];
  rooms: {
    id: string;
    name: string;
    buildingId: string | null;
    unitId: string | null;
    floor: number | null;
    floorLabel?: string | null;
    kind: string | null;
    capacity: number | null;
    accessible: boolean | null;
    assetCount: number;
    code?: string;
    provenance?: { basis?: string; source?: string };
  }[];
  canEdit: boolean;
};
type Asset = {
  id: string;
  name: string;
  roomId: string;
  roomName: string;
  buildingId: string | null;
  buildingName: string | null;
  campusName: string | null;
  inventoryCode: string | null;
  categoryId: string | null;
  unitName: string | null;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  acquiredOn: string | null;
  warrantyUntil: string | null;
  state: string | null;
  criticality: string | null;
  lastServiceOn: string | null;
  nextServiceOn: string | null;
  revision: number | null;
  purchaseCost: string | null;
};
type Result = {
  items: Asset[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    operational: number;
    maintenance: number;
    due: number;
  };
};
const states: Record<string, string> = {
  operational: "Đang sử dụng",
  limited: "Sử dụng hạn chế",
  maintenance: "Đang bảo trì",
  retired: "Ngừng sử dụng",
};
const kinds: Record<string, string> = {
  classroom: "Phòng học",
  lab: "Phòng thí nghiệm",
  office: "Văn phòng",
  library: "Thư viện",
  workshop: "Xưởng thực hành",
  shared: "Không gian chung",
};
const day = (s: string | null) =>
  s
    ? new Intl.DateTimeFormat("vi-VN").format(new Date(s + "T12:00:00"))
    : "Chưa ghi nhận";
export function Campus({
  request,
  institution,
}: {
  request: Request;
  institution: Institution | null;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [result, setResult] = useState<Result | null>(null);
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [site, setSite] = useState(""),
    [building, setBuilding] = useState(""),
    [roomId, setRoomId] = useState(""),
    [floor, setFloor] = useState(""),
    [category, setCategory] = useState(""),
    [state, setState] = useState(""),
    [service, setService] = useState(""),
    [page, setPage] = useState(1),
    [tab, setTab] = useState("assets"),
    [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const registerHeading = useRef<HTMLHeadingElement>(null);
  const assetHeading = useRef<HTMLHeadingElement>(null);
  const returnAssetId = useRef<string | null>(null);
  const returnAsset = useRef<HTMLButtonElement>(null);
  const context = useRef<HTMLDivElement>(null);
  const contextScene = JSON.stringify([building, floor, tab, roomId]);
  useSceneMotion(context, contextScene, "y");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [selected, setSelected] = useState<Asset | null>(null);
  useEffect(() => {
    let current = true;
    request<Catalog>("/api/campus/catalog")
      .then((v) => {
        if (current) setCatalog(v);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [request]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    const p = new URLSearchParams({
      q: search,
      campus: site,
      building,
      category,
      state,
      service,
      page: String(page),
    });
    if (roomId) p.set("room", roomId);
    request<Result>("/api/campus/assets?" + p)
      .then((v) => {
        if (current) setResult(v);
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [
    request,
    search,
    site,
    building,
    roomId,
    category,
    state,
    service,
    page,
    version,
  ]);
  const buildings =
    catalog?.buildings.filter((b) => !site || b.campusId === site) ?? [];
  const activeBuilding = buildings.find((entry) => entry.id === building);
  const activeRoom = catalog?.rooms.find((entry) => entry.id === roomId);
  const [includeLegacyRooms, setIncludeLegacyRooms] = useState(false);
  const hasSourceRooms = catalog?.rooms.some(r => r.provenance?.source === "room.txt");
  const directoryRooms = catalog?.rooms.filter(r => !hasSourceRooms || includeLegacyRooms || r.provenance?.source === "room.txt") || [];
  const rooms =
    directoryRooms.filter(
      (r) =>
        (!floor || (r.floorLabel || String(r.floor)) === floor) &&
        (!building || r.buildingId === building) &&
        (!site || buildings.some((b) => b.id === r.buildingId)) &&
        (!search ||
          (r.id + " " + r.code + " " + r.name)
            .toLocaleLowerCase("vi")
            .includes(search.toLocaleLowerCase("vi"))),
    ) ?? [];
  function goToRegister() {
    requestAnimationFrame(() => registerHeading.current?.focus());
  }
  function closeAsset() {
    setSelected(null);
    requestAnimationFrame(() => {
      (returnAsset.current ?? registerHeading.current)?.focus();
    });
  }
  return (
    <div className="campus-workspace">
      {!selected && (
        <nav className="campus-jump" aria-label="Lối vào cơ sở vật chất">
          <button
            type="button"
            className="button primary"
            onClick={goToRegister}
          >
            Tra cứu phòng và thiết bị{" "}
            <IconChevronRight size={17} aria-hidden="true" />
          </button>
          {institution?.branding?.code === "siu" &&
            !!institution.halls?.length && (
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  document.getElementById("siu-halls-heading")?.focus()
                }
              >
                Khám phá tòa nhà
              </button>
            )}
        </nav>
      )}
      <section className="campus-overview" aria-label="Quy mô cơ sở vật chất">
        <div>
          {institution?.branding?.markUrl ? (
            <img
              className="campus-institution-seal"
              src={institution.branding.markUrl}
              width="64"
              height="64"
              alt="Logo SIU"
            />
          ) : (
            <IconBuildingCommunity size={30} aria-hidden="true" />
          )}
          <h2>
            {institution?.branding?.code === "siu"
              ? institution.name
              : institution?.shortName || "Cơ sở giáo dục"}
          </h2>
          <p>
            {institution?.term} · {institution?.academicYear}
          </p>
        </div>
        <dl>
          {[
            [
              institution?.branding?.code === "siu" ? "Cụm cơ sở" : "Cơ sở",
              institution?.counts.campuses,
            ],
            ["Tòa nhà", institution?.counts.buildings],
            [
              institution?.branding?.code === "siu" &&
              institution.dataMode === "reference"
                ? "Phòng trong danh mục"
                : "Phòng",
              institution?.counts.rooms,
            ],
            [
              institution?.branding?.code === "siu" &&
              institution.dataMode === "reference"
                ? "Thiết bị giả lập"
                : "Thiết bị",
              institution?.counts.assets,
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? "…"}</dd>
            </div>
          ))}
        </dl>
      </section>
      {institution?.branding?.code === "siu" && !selected && (
        <HallDirectory
          institution={institution}
          selected={building}
          choose={(id, chosenFloor) => {
            setRoomId("");
            setFloor(chosenFloor ? String(chosenFloor) : "");
            setBuilding(id);
            setSite(id ? "SIU-THAODIEN" : "");
            setTab("rooms");
            setPage(1);
            setQ("");
            setSearch("");
            goToRegister();
          }}
        />
      )}
      <div className="campus-metrics">
        {[
          {
            label: "Thiết bị có hồ sơ",
            value: result?.summary.total,
            icon: IconDevices,
          },
          {
            label: "Đang sử dụng",
            value: result?.summary.operational,
            icon: IconCheck,
          },
          {
            label: "Đang bảo trì",
            value: result?.summary.maintenance,
            icon: IconTool,
          },
          {
            label: "Đến hạn bảo trì",
            value: result?.summary.due,
            icon: IconCalendarDue,
          },
        ].map((m) => (
          <div className="campus-metric" key={m.label}>
            <m.icon size={23} aria-hidden="true" />
            <span>
              {m.label}
              <strong>{m.value ?? "…"}</strong>
            </span>
          </div>
        ))}
      </div>
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      {selected ? (
        <AssetDetail
          key={selected.id + ":" + selected.revision}
          asset={selected}
          catalog={catalog}
          canEdit={!!catalog?.canEdit}
          request={request}
          heading={assetHeading}
          back={closeAsset}
          saved={() => {
            setNotice("Đã lưu hồ sơ tài sản và lịch sử cập nhật.");
            closeAsset();
            setVersion((v) => v + 1);
          }}
        />
      ) : (
        <section id="campus-register" className="panel campus-register">
          <div className="section-heading">
            <h2 ref={registerHeading} tabIndex={-1}>
              Danh mục cơ sở vật chất
            </h2>
            <div
              className="campus-tabs"
              role="group"
              aria-label="Loại danh mục"
            >
              <button
                aria-pressed={tab === "assets"}
                onClick={() => setTab("assets")}
              >
                Thiết bị
              </button>
              <button
                aria-pressed={tab === "rooms"}
                onClick={() => setTab("rooms")}
              >
                Phòng & không gian
              </button>
            </div>
          </div>
          {activeRoom && <CampusUsage key={activeRoom.id} request={request} roomId={activeRoom.id} />}
          {(activeBuilding || activeRoom || (tab === "rooms" && floor)) && (
            <div className="campus-context" ref={context}>
              {activeBuilding && (
                <svg className="campus-floor-map" viewBox={`0 0 44 ${activeBuilding.floors * 8 + 4}`} aria-hidden="true">
                  {Array.from({ length: activeBuilding.floors }, (_, level) => (
                    <rect key={level} x="3" y={level * 8 + 2} width="38" height="6" rx="1" />
                  ))}
                  <rect className="campus-floor-marker" x="3" y="2" width="38" height="6" rx="1"
                    style={{ opacity: floor && Number.isFinite(Number(floor)) ? 1 : 0, transform: `translateY(${Math.max(0, activeBuilding.floors - (Number(floor) || 1)) * 8}px)` }} />
                </svg>
              )}
              <p>
                {[
                  activeBuilding?.name,
                  floor ? `Tầng ${floor}` : null,
                  tab === "assets" && activeRoom?.name,
                ]
                  .filter(Boolean)
                  .join(" / ")}
              </p>
              {tab === "assets" && roomId && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setRoomId("");
                    setPage(1);
                  }}
                >
                  Bỏ lọc theo phòng
                </button>
              )}
            </div>
          )}
          <form
            className="campus-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(q);
              setPage(1);
            }}
          >
            <label className="campus-search">
              Tìm trong danh mục
              <span>
                <IconSearch size={18} aria-hidden="true" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={
                    tab === "assets"
                      ? "Tên, mã kiểm kê hoặc số sê-ri"
                      : "Mã hoặc tên phòng"
                  }
                />
              </span>
            </label>
            <label>
              Cơ sở
              <select
                aria-label="Cơ sở"
                value={site}
                onChange={(e) => {
                  setFloor("");
                  setRoomId("");
                  setSite(e.target.value);
                  setBuilding("");
                  setPage(1);
                }}
              >
                <option value="">Tất cả cơ sở</option>
                {catalog?.sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tòa nhà
              <select
                aria-label="Tòa nhà"
                value={building}
                onChange={(e) => {
                  setFloor("");
                  setRoomId("");
                  setBuilding(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả tòa nhà</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            {tab === "rooms" && (
              <div>
                <label htmlFor="campus-floor">Tầng</label>
                {hasSourceRooms && <label><input type="checkbox" checked={includeLegacyRooms} onChange={e => {setIncludeLegacyRooms(e.target.checked);setFloor("");}} /> Gồm phòng demo/lịch sử</label>}
                <select id="campus-floor"
                  aria-label="Tầng"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                >
                  <option value="">Tất cả tầng</option>
                  {[
                    ...new Set(
                      directoryRooms
                        .filter(
                          (r) =>
                            (!building || r.buildingId === building) &&
                            (!site ||
                              buildings.some((b) => b.id === r.buildingId)),
                        )
                        .map((r) => r.floorLabel || (r.floor === null ? null : String(r.floor)))
                        .filter((v): v is string => v !== null),
                    ),
                  ]
                    .sort((a, b) => a.localeCompare(b, "vi", { numeric: true }))
                    .map((v) => (
                      <option key={v} value={v}>
                        Tầng {v}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {tab === "assets" && (
              <>
                <label>
                  Nhóm thiết bị
                  <select
                    aria-label="Nhóm thiết bị"
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả nhóm</option>
                    {catalog?.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Trạng thái thiết bị
                  <select
                    aria-label="Trạng thái thiết bị"
                    value={state}
                    onChange={(e) => {
                      setState(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả trạng thái</option>
                    {Object.entries(states).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <button className="button primary" type="submit">
              Tìm danh mục
            </button>
          </form>
          {tab === "assets" && (
            <label className="campus-service-toggle">
              <input
                type="checkbox"
                checked={service === "due"}
                onChange={(e) => {
                  setService(e.target.checked ? "due" : "");
                  setPage(1);
                }}
              />
              Chỉ thiết bị đến hạn bảo trì
            </label>
          )}
          {error ? (
            <div className="message error" role="alert">
              {error}
              <button
                className="text-button"
                onClick={() => setVersion((v) => v + 1)}
              >
                Thử lại
              </button>
            </div>
          ) : loading ? (
            <div className="campus-loading workspace-loading" role="status">
              <IconLoader2 className="campus-spinner" aria-hidden="true" /> Đang
              tải danh mục…
            </div>
          ) : tab === "assets" ? (
            <>
              <p className="campus-result-count">
                <span>{result?.total ?? 0} thiết bị phù hợp</span>
                <span>Ảnh minh họa theo nhóm</span>
              </p>
              <div className="campus-asset-list">
                {result?.items.map((a) => (
                  <button
                    key={a.id}
                    className="campus-asset-row"
                    ref={
                      returnAssetId.current === a.id ? returnAsset : undefined
                    }
                    onClick={() => {
                      returnAssetId.current = a.id;
                      setSelected(a);
                      requestAnimationFrame(() =>
                        assetHeading.current?.focus(),
                      );
                    }}
                  >
                    <CampusPhoto
                      photo={
                        a.categoryId ? devicePhotos[a.categoryId] : undefined
                      }
                    />
                    <span className="campus-asset-name">
                      <strong>{a.name}</strong>
                      <small>
                        {a.inventoryCode || a.id} · {a.roomName}
                      </small>
                    </span>
                    <span className={"asset-state " + (a.state || "")}>
                      {a.state === "operational" ? (
                        <IconCheck size={14} aria-hidden="true" />
                      ) : a.state === "maintenance" ? (
                        <IconTool size={14} aria-hidden="true" />
                      ) : a.state === "retired" ? (
                        <IconArchive size={14} aria-hidden="true" />
                      ) : (
                        <IconAlertTriangle size={14} aria-hidden="true" />
                      )}
                      {states[a.state || ""] || "Chưa có hồ sơ vòng đời"}
                    </span>
                    <span className="campus-asset-service">
                      <small>Bảo trì tiếp theo</small>
                      {day(a.nextServiceOn)}
                    </span>
                    <IconChevronRight size={18} aria-hidden="true" />
                  </button>
                ))}
              </div>
              {!result?.total && (
                <p className="empty">
                  Không có thiết bị phù hợp. Thử đổi bộ lọc.
                </p>
              )}
              <div className="pagination">
                <button
                  className="button secondary"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trang trước
                </button>
                <span>
                  Trang {page} /{" "}
                  {Math.max(1, Math.ceil((result?.total ?? 0) / 25))}
                </span>
                <button
                  className="button secondary"
                  disabled={page * 25 >= (result?.total ?? 0)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="campus-result-count">
                <span>{rooms.length} phòng phù hợp</span>
                <RoomQr rooms={rooms} label="In QR các phòng đang lọc" />
                {institution?.branding?.code === "siu" &&
                  rooms.some((room) => room.kind === "classroom") && (
                    <a
                      href={siuClassroomSource}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Nguồn ảnh phòng học
                    </a>
                  )}
              </p>
              <div className="campus-room-grid">
                {rooms.map((r) => (
                  <article key={r.id}>
                    <CampusPhoto
                      room
                      photo={
                        institution?.branding?.code === "siu" &&
                        r.kind === "classroom"
                          ? siuClassroomPhoto(r.code)
                          : undefined
                      }
                    />
                    <div className="campus-room-body">
                      <h3>{r.code && r.code !== r.name ? `${r.code} · ` : ""}{r.name}</h3>
                      <p>
                        {catalog?.buildings.find((b) => b.id === r.buildingId)
                          ?.name || "Chưa phân tòa nhà"}
                      </p>
                      <dl>
                        <div>
                          <dt>Tầng</dt>
                          <dd>{r.floorLabel ?? r.floor ?? "Chưa ghi nhận"}</dd>
                        </div>
                        <div>
                          <dt>Công năng</dt>
                          <dd>{kinds[r.kind || ""] || "Chưa phân loại"}</dd>
                        </div>
                        <div>
                          <dt>Sức chứa</dt>
                          <dd>{r.capacity ?? "Chưa ghi nhận"}</dd>
                        </div>
                        <div>
                          <dt>Thiết bị</dt>
                          <dd>{r.assetCount}</dd>
                        </div>
                        <div>
                          <dt>Đơn vị</dt>
                          <dd>
                            {catalog?.units.find((u) => u.id === r.unitId)
                              ?.name || "Chưa phân đơn vị"}
                          </dd>
                        </div>
                      </dl>
                      <RoomQr rooms={[r]} label="Mã QR báo sự cố" />
                      <button
                        type="button"
                        className="text-button campus-room-assets"
                        onClick={() => {
                          setRoomId(r.id);
                          setBuilding(r.buildingId || "");
                          setFloor(r.floorLabel || (r.floor === null ? "" : String(r.floor)));
                          setQ("");
                          setSearch("");
                          setPage(1);
                          setTab("assets");
                          goToRegister();
                        }}
                      >
                        Xem thiết bị của phòng{" "}
                        <IconChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {rooms.length === 0 && (
                <p className="empty" role="status">
                  Không có phòng phù hợp. Thử đổi tầng, tòa nhà hoặc từ khóa.
                </p>
              )}
            </>
          )}
        </section>
      )}
      <p className="campus-provenance">
        {institution?.dataMode === "reference"
          ? institution.branding?.code === "siu"
            ? "Bối cảnh SIU; phòng, thiết bị và hồ sơ đang dùng dữ liệu giả lập. "
            : "Đại học giả định · Danh mục và tình huống vận hành tham chiếu. "
          : ""}
        Ngày đến hạn lấy từ hồ sơ bảo trì, không tự xác nhận công việc đã hoàn
        tất.
      </p>
    </div>
  );
}
function CampusPhoto({
  photo,
  room = false,
  alt = "",
}: {
  photo?: CatalogPhoto;
  room?: boolean;
  alt?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const FallbackIcon = room ? IconBuildingCommunity : IconDevices;
  return (
    <span className="campus-photo">
      {photo && failedSrc !== photo.src ? (
        <>
          <img
            src={photo.src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(photo.src)}
          />
          {photo.label && (
            <span className="campus-photo-label">{photo.label}</span>
          )}
        </>
      ) : (
        <FallbackIcon size={24} aria-hidden="true" />
      )}
    </span>
  );
}

function AssetDetail({
  asset: a,
  canEdit,
  catalog,
  request,
  back,
  heading,
  saved,
}: {
  asset: Asset;
  canEdit: boolean;
  catalog: Catalog | null;
  request: Request;
  back: () => void;
  heading: React.Ref<HTMLHeadingElement>;
  saved: () => void;
}) {
  const photo = a.categoryId ? devicePhotos[a.categoryId] : undefined;
  const [viewPhoto, setViewPhoto] = useState(false);
  const photoOpener = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState(a.state || "operational"),
    [criticality, setCriticality] = useState(a.criticality || "normal"),
    [last, setLast] = useState(a.lastServiceOn || ""),
    [next, setNext] = useState(a.nextServiceOn || ""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dirty =
    state !== a.state ||
    criticality !== a.criticality ||
    last !== (a.lastServiceOn || "") ||
    next !== (a.nextServiceOn || "") ||
    !!reason;
  // The standard workspace navigation guard also protects an unfinished inventory edit.
  useUnsavedChanges(canEdit && !!a.revision && dirty, {
    view: "campus",
    caseId: null,
  });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/api/campus/assets/" + encodeURIComponent(a.id), {
        method: "PATCH",
        body: JSON.stringify({
          revision: a.revision,
          state,
          criticality,
          lastServiceOn: last || null,
          nextServiceOn: next || null,
          reason,
        }),
      });
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể lưu tài sản.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel campus-detail">
      <button
        className="text-button"
        onClick={() => {
          if (confirmCaseRefresh("campus", null)) back();
        }}
      >
        <IconArrowLeft size={17} aria-hidden="true" /> Về danh mục
      </button>
      <header>
        {photo ? <button type="button" className="campus-photo-open" ref={photoOpener}
          aria-haspopup="dialog" aria-label={`Phóng to ảnh minh họa: ${a.name}`} onClick={() => setViewPhoto(true)}>
          <CampusPhoto photo={photo} />
          <span className="campus-photo-zoom"><IconArrowsMaximize size={15} aria-hidden="true" />Phóng to</span>
        </button> :
        <CampusPhoto
          photo={photo}
          alt={
            catalog?.categories.find((category) => category.id === a.categoryId)
              ?.name || ""
          }
        />}
        <div>
          <p>{a.inventoryCode || a.id}</p>
          <h2 ref={heading} tabIndex={-1}>
            {a.name}
          </h2>
          <p>
            {a.campusName} · {a.buildingName} · {a.roomName}
          </p>
          {photo && (
            <a
              className="campus-photo-source"
              href={photo.source}
              target="_blank"
              rel="noreferrer"
            >
              Nguồn ảnh minh họa
            </a>
          )}
        </div>
      </header>
      {viewPhoto && photo && <CatalogPhotoViewer photo={photo} name={a.name} close={() => {
        setViewPhoto(false);
        photoOpener.current?.focus({ preventScroll: true });
      }} />}
      <CampusUsage key={a.id} request={request} roomId={a.roomId} assetId={a.id} />
      <div className="campus-detail-columns">
        <div>
          <h3>Hồ sơ tài sản</h3>
          <dl className="campus-facts">
            {[
              ["Đơn vị quản lý", a.unitName],
              ["Nhà sản xuất", a.manufacturer],
              ["Model", a.model],
              ["Số sê-ri", a.serialNumber],
              ["Ngày mua", day(a.acquiredOn)],
              ["Bảo hành đến", day(a.warrantyUntil)],
              [
                "Mức quan trọng",
                { normal: "Thông thường", high: "Cao", critical: "Thiết yếu" }[
                  a.criticality || "normal"
                ],
              ],
              ...(a.purchaseCost
                ? [
                    [
                      "Nguyên giá",
                      Number(a.purchaseCost).toLocaleString("vi-VN") + " đ",
                    ],
                  ]
                : []),
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v || "Chưa ghi nhận"}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="campus-service-card">
          <h3>
            <IconTool size={20} aria-hidden="true" /> Tình trạng & bảo trì
          </h3>
          {canEdit && !a.revision ? (
            <RegisterAsset
              asset={a}
              catalog={catalog}
              request={request}
              saved={saved}
            />
          ) : canEdit && a.revision ? (
            <form onSubmit={save}>
              <fieldset disabled={busy}>
                <label>
                  Tình trạng tài sản
                  <select
                    aria-label="Tình trạng tài sản"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                  >
                    {Object.entries(states).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Mức quan trọng
                  <select
                    aria-label="Mức quan trọng"
                    value={criticality}
                    onChange={(e) => setCriticality(e.target.value)}
                  >
                    <option value="normal">Thông thường</option>
                    <option value="high">Cao</option>
                    <option value="critical">Thiết yếu</option>
                  </select>
                </label>
                <label>
                  Bảo trì gần nhất
                  <input
                    type="date"
                    value={last}
                    min={a.acquiredOn || undefined}
                    onChange={(e) => setLast(e.target.value)}
                  />
                </label>
                <label>
                  Bảo trì tiếp theo
                  <input
                    type="date"
                    value={next}
                    min={last || undefined}
                    onChange={(e) => setNext(e.target.value)}
                  />
                </label>
                <label>
                  Lý do cập nhật
                  <textarea
                    required
                    minLength={10}
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ghi rõ biên bản hoặc kết quả kiểm tra làm căn cứ"
                  />
                </label>
              </fieldset>
              {error && (
                <p className="message error" role="alert">
                  {error}
                </p>
              )}
              <button
                type="submit"
                className="button primary"
                disabled={busy || !dirty}
                aria-busy={busy}
              >
                {busy ? (
                  <IconLoader2 className="campus-spinner" aria-hidden="true" />
                ) : (
                  <IconCheck size={18} aria-hidden="true" />
                )}
                {busy ? "Đang lưu…" : "Lưu hồ sơ tài sản"}
              </button>
            </form>
          ) : (
            <dl className="campus-facts">
              <div>
                <dt>Trạng thái</dt>
                <dd>{states[a.state || ""] || "Chưa phân loại"}</dd>
              </div>
              <div>
                <dt>Bảo trì gần nhất</dt>
                <dd>{day(a.lastServiceOn)}</dd>
              </div>
              <div>
                <dt>Bảo trì tiếp theo</dt>
                <dd>{day(a.nextServiceOn)}</dd>
              </div>
            </dl>
          )}
        </div>
      </div>
      <AssetMaintenance request={request} assetId={a.id} revision={a.revision ?? null} canEdit={canEdit} saved={saved} />
    </section>
  );
}

function RegisterAsset({
  asset,
  catalog,
  request,
  saved,
}: {
  asset: Asset;
  catalog: Catalog | null;
  request: Request;
  saved: () => void;
}) {
  const [form, setForm] = useState({
    inventoryCode: "",
    categoryId: "",
    unitId: "",
    manufacturer: "",
    model: "",
    serialNumber: "",
    acquiredOn: "",
    warrantyUntil: "",
    purchaseCost: "",
    reason: "",
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const clearDirty = useUnsavedChanges(Object.values(form).some(Boolean), {
    view: "campus",
    caseId: null,
  });
  const change = (key: keyof typeof form, value: string) =>
    setForm((v) => ({ ...v, [key]: value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(
        "/api/campus/assets/" + encodeURIComponent(asset.id) + "/details",
        {
          method: "PUT",
          body: JSON.stringify({
            ...form,
            serialNumber: form.serialNumber || null,
            warrantyUntil: form.warrantyUntil || null,
            purchaseCost: Number(form.purchaseCost),
          }),
        },
      );
      clearDirty();
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa lập được hồ sơ tài sản.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <p>
        Thiết bị đã có trong danh mục phòng. Bổ sung thông tin kiểm kê để theo
        dõi vòng đời.
      </p>
      <fieldset disabled={busy}>
        <label>
          Mã kiểm kê
          <input
            required
            minLength={2}
            maxLength={80}
            value={form.inventoryCode}
            onChange={(e) => change("inventoryCode", e.target.value)}
          />
        </label>
        <label>
          Loại thiết bị
          <select
            aria-label="Loại thiết bị"
            required
            value={form.categoryId}
            onChange={(e) => change("categoryId", e.target.value)}
          >
            <option value="">Chọn nhóm thiết bị</option>
            {catalog?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Đơn vị quản lý
          <select
            aria-label="Đơn vị quản lý"
            required
            value={form.unitId}
            onChange={(e) => change("unitId", e.target.value)}
          >
            <option value="">Chọn đơn vị</option>
            {catalog?.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nhà sản xuất
          <input
            required
            minLength={2}
            maxLength={160}
            value={form.manufacturer}
            onChange={(e) => change("manufacturer", e.target.value)}
          />
        </label>
        <label>
          Model
          <input
            required
            maxLength={160}
            value={form.model}
            onChange={(e) => change("model", e.target.value)}
          />
        </label>
        <label>
          Số sê-ri
          <input
            maxLength={160}
            value={form.serialNumber}
            onChange={(e) => change("serialNumber", e.target.value)}
          />
        </label>
        <label>
          Ngày mua
          <input
            required
            type="date"
            value={form.acquiredOn}
            onChange={(e) => change("acquiredOn", e.target.value)}
          />
        </label>
        <label>
          Bảo hành đến
          <input
            type="date"
            min={form.acquiredOn || undefined}
            value={form.warrantyUntil}
            onChange={(e) => change("warrantyUntil", e.target.value)}
          />
        </label>
        <label>
          Nguyên giá (đồng)
          <input
            required
            type="number"
            min={0}
            max={100000000000}
            step={1}
            value={form.purchaseCost}
            onChange={(e) => change("purchaseCost", e.target.value)}
          />
        </label>
        <label>
          Căn cứ lập hồ sơ
          <textarea
            required
            minLength={10}
            maxLength={1000}
            value={form.reason}
            onChange={(e) => change("reason", e.target.value)}
          />
        </label>
      </fieldset>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="button primary"
        disabled={busy}
        aria-busy={busy}
      >
        {busy ? "Đang lập hồ sơ…" : "Lập hồ sơ kiểm kê"}
      </button>
    </form>
  );
}
