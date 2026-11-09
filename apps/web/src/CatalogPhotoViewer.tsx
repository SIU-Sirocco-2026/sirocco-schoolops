// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useRef, useState } from "react";
import { IconExternalLink, IconX } from "@tabler/icons-react";
import { cycleDialogFocus } from "./dialog-focus.js";
import type { CatalogPhoto } from "./campus-media.js";

export function CatalogPhotoViewer({ photo, name, close }: {
  photo: CatalogPhoto;
  name: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    dialog.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);
  return (
    <dialog ref={dialog} className="image-viewer catalog-image-viewer" aria-labelledby={titleId}
      onClose={close} onKeyDown={cycleDialogFocus}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
          dialog.current?.close();
      }}>
      <div className="image-viewer-content">
        <div className="image-viewer-heading">
          <strong id={titleId}>Ảnh minh họa: {name}</strong>
          <button autoFocus type="button" className="button secondary" aria-label="Đóng xem ảnh" onClick={() => dialog.current?.close()}>
            <IconX size={18} aria-hidden="true" />Đóng
          </button>
        </div>
        {failed ? <div className="catalog-image-error">
          <p role="alert">Chưa tải được ảnh minh họa.</p>
          <button type="button" className="button secondary" onClick={() => { setAttempt(attempt + 1); setFailed(false); }}>Thử tải lại ảnh</button>
        </div> : <img key={attempt} src={photo.src} alt={`Ảnh minh họa cho nhóm thiết bị ${name}`} onError={() => setFailed(true)} />}
        <div className="image-viewer-footer">
          <span>Ảnh minh họa theo nhóm, không phải ảnh chụp riêng tài sản này.</span>
          <a className="catalog-image-source" href={photo.source} target="_blank" rel="noreferrer">
            Nguồn ảnh minh họa<IconExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </dialog>
  );
}
