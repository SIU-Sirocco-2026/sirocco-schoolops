// SPDX-License-Identifier: Apache-2.0
import { cycleDialogFocus } from "./dialog-focus.js";
import { useSceneMotion } from "./scene-motion.js";
import { useEffect, useId, useRef, useState } from "react";
import {
  IconArrowUpRight,
  IconBuildingCommunity,
  IconMapPin,
  IconX,
} from "@tabler/icons-react";
import type { Institution } from "./Campus.js";
import { surveyFor } from "./campus-survey.js";
import { SurveyFloors } from "./SurveyFloors.js";
import {
  siuBrochureUrl,
  siuHallMedia,
  type HallImage,
} from "./siu-hall-media.js";

type Hall = NonNullable<Institution["halls"]>[number];

export function HallPhoto({
  image,
  thumbnail = false,
  sizes = "90px",
}: {
  image: HallImage;
  thumbnail?: boolean;
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image.src]);
  return failed ? (
    <span
      className="hall-photo-fallback"
      role="img"
      aria-label={`Không tải được hình: ${image.caption}`}
    >
      <IconBuildingCommunity size={36} aria-hidden="true" />
      <span>Hình ảnh tạm thời chưa tải được</span>
    </span>
  ) : (
    <img
      src={thumbnail ? image.thumbnail : image.src}
      srcSet={
        thumbnail && image.thumbnailWidth < image.width
          ? `${image.thumbnail} ${image.thumbnailWidth}w, ${image.src} ${image.width}w`
          : undefined
      }
      sizes={thumbnail ? sizes : undefined}
      alt={
        image.caption +
        (image.kind === "Ảnh chụp"
          ? ""
          : ` (${image.kind.toLocaleLowerCase("vi")})`)
      }
      loading={thumbnail ? "lazy" : "eager"}
      decoding="async"
      width={image.width}
      height={image.height}
      onError={() => setFailed(true)}
    />
  );
}

export function HallExplorer({
  hall,
  choose,
  dismiss,
}: {
  hall: Hall;
  choose?: (id: string, floor?: number) => void;
  dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [view, setView] = useState(0);
  const gallery = useRef<HTMLDivElement>(null);
  useSceneMotion(gallery, view);
  const images = siuHallMedia[hall.id] || [];
  const current = images[view] || images[0];
  const survey = surveyFor(hall.id);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  if (!current) return null;
  const openRooms = (floor?: number) => {
    // Close first so native dialog focus restoration cannot steal register focus.
    dialog.current?.close();
    choose?.(hall.id, floor);
  };
  return (
    <dialog
      ref={dialog}
      className="hall-explorer"
      aria-labelledby={headingId}
      onClose={dismiss}
      onKeyDown={cycleDialogFocus}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          event.currentTarget.close();
      }}
    >
      <div className="hall-explorer-header">
        <span>
          <IconBuildingCommunity size={18} aria-hidden="true" /> SIU Thảo Điền
        </span>
        <button
          type="button"
          className="hall-explorer-close"
          aria-label="Đóng chi tiết tòa nhà"
          autoFocus
          onClick={() => dialog.current?.close()}
        >
          <IconX size={22} aria-hidden="true" />
        </button>
      </div>
      <div className="hall-explorer-layout">
        <div className="hall-gallery">
          <figure className="hall-gallery-main">
            <div className="hall-gallery-stage">
              <div className="hall-gallery-frame" ref={gallery}>
                <HallPhoto image={current} />
              </div>
            </div>
            <figcaption aria-live="polite" aria-atomic="true">
              <strong>{current.caption}</strong>
              <span>{current.kind} trong brochure SIU 2025</span>
            </figcaption>
          </figure>
          {images.length > 1 && (
            <div
              className="hall-gallery-thumbs"
              role="group"
              aria-label={`Các góc nhìn của ${hall.name}`}
            >
              {images.map((item, index) => (
                <button
                  type="button"
                  key={item.src}
                  aria-pressed={view === index}
                  aria-label={`Xem ${item.caption.toLocaleLowerCase("vi")}`}
                  onClick={() => setView(index)}
                >
                  <HallPhoto image={item} thumbnail />
                </button>
              ))}
            </div>
          )}
          <a
            className="hall-media-source"
            href={`${siuBrochureUrl}#page=${current.page}`}
            target="_blank"
            rel="noreferrer"
          >
            Nguồn SIU: brochure 2025, trang PDF {current.page}
            <IconArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
        <div className="hall-explorer-copy">
          <h2 id={headingId}>{hall.name}</h2>
          <p className="hall-address">
            <IconMapPin size={17} aria-hidden="true" />
            {hall.address}
          </p>
          <p className="hall-explorer-description">
            {hall.provenance.description}
          </p>
          {current.kind !== "Ảnh chụp" && (
            <p className="hall-render-note">
              Hình minh họa do SIU công bố trong brochure; không dùng để xác
              nhận hiện trạng công trình.
            </p>
          )}
          <div className="hall-explorer-facts">
            <div>
              <span>Quy mô tòa</span>
              <strong>
                {hall.provenance.floorLabel || `${hall.floors} tầng`}
              </strong>
            </div>
            <div>
              <span>Phòng giả lập</span>
              <strong>{hall.roomCount}</strong>
            </div>
          </div>
          {survey && <SurveyFloors survey={survey} />}
          <details className="survey-demo-disclosure">
            <summary>Danh mục phòng giả lập</summary>
          <section
            className="hall-floor-preview"
            aria-label={`Phân tầng giả lập của ${hall.name}`}
          >
            <h3>Phòng trong danh mục demo</h3>
            <p>
              Phân bố phòng phục vụ demo, không phải mặt bằng thực tế của SIU.
            </p>
            <div className="hall-floor-stack">
              {Array.from(
                { length: hall.floors },
                (_, index) => hall.floors - index,
              ).map((floor) =>
                choose ? (
                  <button
                    type="button"
                    key={floor}
                    onClick={() => openRooms(floor)}
                    aria-label={`Xem phòng tầng ${floor} tại ${hall.name}`}
                  >
                    <strong>Tầng {floor}</strong>
                    <span>{floor % 2 === 0 ? 4 : 3} phòng giả lập</span>
                    <IconArrowUpRight size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <div key={floor}>
                    <strong>Tầng {floor}</strong>
                    <span>{floor % 2 === 0 ? 4 : 3} phòng giả lập</span>
                  </div>
                ),
              )}
            </div>
          </section>
          </details>
          {choose ? (
            <button
              type="button"
              className="hall-explorer-rooms"
              onClick={() => openRooms()}
            >
              Xem tất cả phòng
              <IconArrowUpRight size={18} aria-hidden="true" />
            </button>
          ) : (
            <p className="hall-explorer-signin">
              Đăng nhập để xem danh mục phòng và thiết bị theo tòa.
            </p>
          )}
          {hall.provenance.addressNote && (
            <p className="hall-explorer-address-note">
              {hall.provenance.addressNote}
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}
