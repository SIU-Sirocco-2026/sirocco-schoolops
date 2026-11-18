// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from "react";
import {
  IconBuildingCommunity,
  IconMapPin,
  IconArrowUpRight,
  IconCheck,
} from "@tabler/icons-react";
import type { Institution } from "./Campus.js";
import { HallExplorer, HallPhoto } from "./HallExplorer.js";
import { siuHallMedia } from "./siu-hall-media.js";
import { CampusMap } from "./CampusMap.js";
import { surveyFor } from "./campus-survey.js";
import "./campus-survey.css";

export function HallDirectory({
  institution,
  selected,
  choose,
}: {
  institution: Institution;
  selected?: string;
  choose?: (id: string, floor?: string | number) => void;
}) {
  const [exploring, setExploring] = useState<string | null>(null);
  const [view, setView] = useState<"halls" | "survey">("halls");
  const opener = useRef<HTMLButtonElement | null>(null);
  const activeHall = institution.halls?.find((hall) => hall.id === exploring);
  if (!institution.halls?.length || institution.branding?.code !== "siu")
    return null;
  return (
    <section className="hall-directory" aria-labelledby="siu-halls-heading">
      <div className="hall-directory-heading">
        <div>
          <h2 id="siu-halls-heading" tabIndex={-1}>
            Các cơ sở SIU
          </h2>
          <p>Cụm cơ sở Thảo Điền</p>
        </div>
        {choose && (
          <button
            type="button"
            className="text-button"
            onClick={() => choose("")}
          >
            Xem tất cả phòng
          </button>
        )}
      </div>
      <div className="campus-reference-tabs" role="group" aria-label="Khám phá cơ sở SIU">
        <button type="button" aria-pressed={view === "halls"} onClick={() => setView("halls")}>Ảnh các tòa nhà</button>
        <button type="button" aria-pressed={view === "survey"} onClick={() => setView("survey")}>Bản đồ & phòng</button>
      </div>
      {view === "survey" && <CampusMap openHall={(id, button) => { opener.current = button; setExploring(id); }} />}
      <div hidden={view !== "halls"}>
      <div className="hall-directory-grid">
        {[...institution.halls]
          .sort(
            (a, b) =>
              ["SIU-LEW", "SIU-ELI", "SIU-MCC", "SIU-FLE", "SIU-DOA"].indexOf(
                a.id,
              ) -
              ["SIU-LEW", "SIU-ELI", "SIU-MCC", "SIU-FLE", "SIU-DOA"].indexOf(
                b.id,
              ),
          )
          .map((hall) => (
            <article
              key={hall.id}
              className={
                selected === hall.id ? "hall-card is-selected" : "hall-card"
              }
              data-hall={hall.id}
            >
              {siuHallMedia[hall.id]?.[0] && (
                <button
                  type="button"
                  className="hall-cover"
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setExploring(hall.id);
                  }}
                >
                  <span className="hall-cover-image">
                    <HallPhoto
                      image={siuHallMedia[hall.id]![0]!}
                      thumbnail
                      sizes={
                        ["SIU-FLE", "SIU-DOA"].includes(hall.id)
                          ? "(max-width: 760px) 300px, 50vw"
                          : "(max-width: 760px) 300px, (max-width: 1100px) 50vw, 33vw"
                      }
                    />
                  </span>
                  <span className="hall-cover-caption">
                    <span>{siuHallMedia[hall.id]![0]!.kind} từ SIU</span>
                    <span>
                      Khám phá{" "}
                      <span className="visually-hidden">{hall.name}</span>
                      <IconArrowUpRight size={15} aria-hidden="true" />
                    </span>
                  </span>
                </button>
              )}
              <div className="hall-card-content">
                <div className="hall-card-top">
                  <span className="hall-code">
                    <IconBuildingCommunity size={19} aria-hidden="true" />
                    {hall.provenance.code || hall.name.slice(0, 3)}
                  </span>
                  <span className="hall-verified">
                    <IconCheck size={13} aria-hidden="true" />
                    {hall.provenance.addressNote
                      ? "Có ghi chú"
                      : "Địa chỉ công bố"}
                  </span>
                </div>
                <h3>{hall.name}</h3>
                {surveyFor(hall.id) && <span className="hall-survey-label">Có danh sách phòng và tầng</span>}
                <p className="hall-address">
                  <IconMapPin size={16} aria-hidden="true" />
                  {hall.address}
                </p>
                <dl>
                  <div>
                    <dt>Quy mô tòa</dt>
                    <dd>
                      {hall.provenance.floorLabel || hall.floors + " tầng"}
                    </dd>
                  </div>
                  <div>
                    <dt>Phòng trong danh mục</dt>
                    <dd>{hall.roomCount}</dd>
                  </div>
                </dl>
                {hall.provenance.addressNote && (
                  <details className="hall-source-note">
                    <summary>Ghi chú địa chỉ Eliot</summary>
                    <p>{hall.provenance.addressNote}</p>
                  </details>
                )}
                {choose && (
                  <button
                    type="button"
                    className="hall-open"
                    aria-label={`Xem phòng tại ${hall.name}`}
                    aria-pressed={selected === hall.id}
                    onClick={() => choose(hall.id)}
                  >
                    {selected === hall.id ? "Đang xem phòng" : "Xem phòng"}
                    <IconArrowUpRight size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
            </article>
          ))}
      </div>
      </div>
      {activeHall && (
        <HallExplorer
          key={activeHall.id}
          hall={activeHall}
          choose={choose}
          dismiss={() => {
            setExploring(null);
            opener.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <details className="institution-data-note">
        <summary>Thông tin công bố và dữ liệu giả lập</summary>
        <p>{institution.branding.dataNotice}</p>
        <p>Danh sách tầng và phòng lấy từ room.txt do người dùng cung cấp. Phòng thiếu tên vẫn được giữ theo mã; các khu vực chưa có mã được liệt kê theo tầng.</p>
        <p>Phòng và thiết bị demo có lịch sử vẫn được giữ trong danh mục. Có thể xem thêm bằng lựa chọn “Gồm phòng demo/lịch sử”.</p>
        <ul>
          {institution.branding.sources?.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
