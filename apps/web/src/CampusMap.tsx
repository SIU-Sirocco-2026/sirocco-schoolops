// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useRef, useState } from "react";
import { IconArrowsMaximize, IconMinus, IconPlus, IconX, IconMapPin } from "@tabler/icons-react";
import { campusSurveys, surveySource } from "./campus-survey.js";
import { SurveyFloors } from "./SurveyFloors.js";
import { cycleDialogFocus } from "./dialog-focus.js";

const mapPath = "/brand/siu-thao-dien-map.png";
export function CampusMap({ openHall }: { openHall: (id: string, opener: HTMLButtonElement) => void }) {
  const [selected, setSelected] = useState("SIU-LEW");
  const [expanded, setExpanded] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const survey = campusSurveys.find(item => item.id === selected)!;
  return <section className="campus-survey" aria-label="Bản đồ và khảo sát cơ sở SIU">
    <div className="campus-survey-intro">
      <div><h3>Bản đồ và khảo sát cơ sở</h3><p>{campusSurveys.length} cơ sở trong bảng khảo sát. Chọn cơ sở để xem tầng, phòng và công năng đã ghi nhận.</p></div>
      <a href={surveySource.url} target="_blank" rel="noreferrer">Nguồn khảo sát</a>
    </div>
    <div className="campus-survey-layout">
      <figure className="campus-map-preview">
        <button ref={opener} type="button" aria-haspopup="dialog" className="campus-map-open" onClick={() => setExpanded(true)}>
          <picture>
            <source type="image/webp" srcSet="/brand/siu-thao-dien-map-preview.webp" />
            <img src={mapPath} width="2048" height="1320" alt="Sơ đồ cụm cơ sở SIU Thảo Điền và các địa điểm bãi đỗ được ghi trên ảnh người dùng cung cấp" loading="lazy" />
          </picture>
          <span><IconArrowsMaximize size={17} aria-hidden="true" />Phóng to bản đồ</span>
        </button>
        <figcaption>Ảnh bản đồ do người dùng cung cấp · địa chỉ bên dưới chép từ ảnh.</figcaption>
        <details className="campus-map-note"><summary>Đọc chú thích trên bản đồ</summary>
          <p>Ảnh gốc ghi “opening soon” tại Eliot và “project” tại McCarthy, chưa có ngày phát hành. Các chú thích này được giữ nguyên trên ảnh.</p>
          <p>Ảnh cũng đánh dấu 49 và 51 Quốc Hương là bãi đỗ ngoài cơ sở; bảng khảo sát chưa ghi hiện trạng các bãi này.</p>
        </details>
      </figure>
      <div className="campus-survey-detail">
        <div className="survey-campus-tabs" role="group" aria-label="Chọn cơ sở khảo sát">
          {campusSurveys.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id} aria-controls="survey-campus-detail" onClick={() => setSelected(item.id)}>{item.name.replace(" Campus", "")}</button>)}
        </div>
        <div id="survey-campus-detail">
          <h3>{survey.name}</h3>
          <p className="survey-address"><IconMapPin size={17} aria-hidden="true" />{survey.address} · theo bản đồ cung cấp</p>
          <SurveyFloors survey={survey} />
          {survey.id !== "SIU-GRAD" ? <button type="button" className="button secondary" onClick={event => openHall(survey.id, event.currentTarget)}>Xem ảnh và danh mục {survey.name.replace(" Campus", "")}</button>
            : <p className="survey-source-note">Cơ sở này được bổ sung vào thông tin khảo sát; danh mục demo hiện chưa có phòng hoặc tài sản tương ứng.</p>}
        </div>
      </div>
    </div>
    {expanded && <MapViewer close={() => { setExpanded(false); opener.current?.focus({ preventScroll: true }); }} />}
  </section>;
}

function MapViewer({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const restoreScroll = useRef<(() => void) | null>(null);
  useEffect(() => {
    const previous = document.body.style.overflow;
    const restore = () => { document.body.style.overflow = previous; };
    restoreScroll.current = restore;
    // Commit scroll locking before native dialog focus forces a layout.
    document.body.style.overflow = "hidden";
    dialog.current?.showModal();
    if (document.activeElement !== closeButton.current)
      closeButton.current?.focus({ preventScroll: true });
    return () => { restore(); restoreScroll.current = null; };
  }, []);
  function requestClose() {
    // Native close restores focus; combine its layout with scroll restoration.
    restoreScroll.current?.();
    dialog.current?.close();
  }
  return <dialog className="campus-map-viewer" ref={dialog} aria-labelledby={titleId} onClose={close} onCancel={event => { event.preventDefault(); requestClose(); }} onKeyDown={cycleDialogFocus}
    onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if(event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) requestClose(); } }}>
    <div className="campus-map-toolbar">
      <strong id={titleId}>Bản đồ SIU Thảo Điền</strong>
      <div>
        <button type="button" className="button secondary" aria-label="Thu nhỏ bản đồ" disabled={zoom === 1} onClick={() => setZoom(Math.max(1, zoom - .5))}><IconMinus size={18} aria-hidden="true" /></button>
        <button type="button" className="button secondary" aria-label="Vừa khung bản đồ" onClick={() => setZoom(1)}>{zoom * 100}%</button>
        <button type="button" className="button secondary" aria-label="Phóng to bản đồ" disabled={zoom === 3} onClick={() => setZoom(Math.min(3, zoom + .5))}><IconPlus size={18} aria-hidden="true" /></button>
        <button ref={closeButton} autoFocus type="button" className="button secondary" aria-label="Đóng bản đồ" onClick={requestClose}><IconX size={18} aria-hidden="true" />Đóng</button>
      </div>
    </div>
    <div className="campus-map-canvas" tabIndex={0} aria-label="Vùng bản đồ, cuộn để xem khi phóng to">
      {failed ? <p role="alert">Chưa tải được bản đồ. <a href={mapPath} target="_blank" rel="noreferrer">Mở ảnh gốc</a></p>
        : <img src={mapPath} alt="Bản đồ cơ sở và bãi đỗ SIU Thảo Điền, ảnh gốc do người dùng cung cấp" style={{ width: `${zoom * 100}%` }} onError={() => setFailed(true)} />}
    </div>
    <p className="campus-map-viewer-note">Ảnh do người dùng cung cấp. Dùng nút +/− để phóng to, cuộn để xem chi tiết. <a href={mapPath} target="_blank" rel="noreferrer">Mở ảnh gốc</a></p>
  </dialog>;
}
