// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { roomReportUrl } from "./room-links.js";
import { cycleDialogFocus } from "./dialog-focus.js";
import "./room-qr.css";
type Room = {
  id: string;
  name: string;
  code?: string;
  floorLabel?: string | null;
};
export function RoomQr({
  rooms,
  label = "In mã QR phòng",
}: {
  rooms: Room[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button secondary"
        disabled={!rooms.length}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open &&
        createPortal(
          <RoomQrDialog rooms={rooms} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
function RoomQrDialog({ rooms, close }: { rooms: Room[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [origin, setOrigin] = useState(window.location.origin);
  const [items, setItems] = useState<
    { room: Room; url: string; image: string }[]
  >([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setItems([]);
    void import("qrcode")
      .then(({ default: QRCode }) =>
        Promise.all(
          rooms.map(async (room) => {
            const url = roomReportUrl(origin, room.id);
            return {
              room,
              url,
              image: await QRCode.toDataURL(url, {
                width: 256,
                margin: 2,
                errorCorrectionLevel: "M",
              }),
            };
          }),
        ),
      )
      .then((result) => {
        if (current) setItems(result);
      })
      .catch(() => {
        if (current)
          setError(
            "Nhập địa chỉ ứng dụng HTTP/HTTPS hợp lệ, không kèm thông tin đăng nhập.",
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [rooms, origin]);
  return (
    <dialog
      ref={dialog}
      className="room-qr-dialog"
      aria-label="Mã QR báo sự cố theo phòng"
      onClose={close}
      onKeyDown={cycleDialogFocus}
    >
      <style media="print">{"@page { size: A4; margin: 12mm; }"}</style>
      <div className="room-qr-controls">
        <h2>Mã QR báo sự cố theo phòng</h2>
        <p>
          Quét mã để đăng nhập và mở biểu mẫu đúng phòng. Mã dùng ID ổn định nên
          vẫn hoạt động khi đổi tên phòng.
        </p>
        <label>
          Địa chỉ ứng dụng khi quét
          <input
            type="url"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
          />
        </label>
        <p>
          Điện thoại cần truy cập được địa chỉ này. Khi in để dùng ngoài máy
          hiện tại, chọn địa chỉ mạng hoặc tên miền của ứng dụng.
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          type="button"
          className="button primary"
          disabled={loading || !items.length}
          onClick={() => window.print()}
        >
          In {items.length} mã QR
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => dialog.current?.close()}
        >
          Đóng
        </button>
      </div>
      {loading && <p role="status">Đang tạo mã QR…</p>}
      <div className="room-qr-grid">
        {items.map(({ room, url, image }) => (
          <article key={room.id}>
            <h3>{room.code || room.id}</h3>
            <p>{room.name}</p>
            {room.floorLabel && <p>Tầng {room.floorLabel}</p>}
            <img
              src={image}
              width={256}
              height={256}
              alt={`Mã QR báo sự cố tại ${room.code || room.id}`}
            />
            <a href={url}>{url}</a>
            <p>Quét mã để báo sự cố cơ sở vật chất</p>
          </article>
        ))}
      </div>
    </dialog>
  );
}
