// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { motionAllowed, useProgressFill } from "./scene-motion.js";
import {
  IconFilePlus,
  IconSearch,
  IconUserCheck,
  IconTool,
  IconClipboardCheck,
  IconFlagCheck,
  IconCheck,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";

const positions: Record<string, number> = {
  verification: 1,
  supplement: 0,
  assignment: 2,
  assigned: 3,
  in_progress: 3,
  budget_review: 3,
  acceptance: 4,
  closed: 5,
};
const steps = ["Ghi nhận", "Xác minh", "Giao việc", "Xử lý", "Nghiệm thu", "Hoàn tất"];
const icons = [IconFilePlus, IconSearch, IconUserCheck, IconTool, IconClipboardCheck, IconFlagCheck];

export function CaseProgress({
  status,
  owner,
  pending = false,
}: {
  status: string;
  owner?: string;
  pending?: boolean;
}) {
  const current = positions[status] ?? 0;
  const body = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const confirmed = useRef(pending ? 0 : current);
  if (!pending) confirmed.current = current;
  const ratio = confirmed.current / (steps.length - 1);
  useProgressFill(fill, ratio, pending);
  const courier = useRef<HTMLSpanElement>(null);
  const previous = useRef({ status, current });
  const [handoff, setHandoff] = useState("");
  const [showHandoff, setShowHandoff] = useState(false);
  useEffect(() => {
    if (!handoff) return;
    setShowHandoff(true);
    const timer = window.setTimeout(() => setShowHandoff(false), 5000);
    return () => window.clearTimeout(timer);
  }, [handoff]);
  useLayoutEffect(() => {
    if (pending || previous.current.status === status) return;
    const from = previous.current.current;
    previous.current = { status, current };
    setHandoff(from === current ? `Đã cập nhật: ${steps[current]}`
      : `Đã chuyển: ${steps[from]} → ${steps[current]}`);
    const node = body.current;
    const dot = courier.current;
    if (!node || !dot || !motionAllowed(node)) return;
    const markers = node.querySelectorAll<HTMLElement>(".progress-marker");
    const origin = node.getBoundingClientRect();
    const start = markers[from]?.getBoundingClientRect();
    const end = markers[current]?.getBoundingClientRect();
    if (!start || !end) return;
    const at = (r: DOMRect) => `translate(${r.x - origin.x + r.width / 2 - 6}px, ${r.y - origin.y + r.height / 2 - 6}px)`;
    const flight = dot.animate([
      { transform: at(start), opacity: 1 },
      { transform: at(end), opacity: 1 },
    ], { duration: 240, easing: "cubic-bezier(0.77, 0, 0.175, 1)" });
    const arrival = markers[current]!.animate([
      { transform: "scale(0.88)" }, { transform: "scale(1)" },
    ], { duration: 180, delay: from === current ? 0 : 120, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    const stop = () => { flight.cancel(); arrival.cancel(); };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    window.addEventListener("keydown", stop, { once: true });
    reduce.addEventListener("change", stop, { once: true });
    return () => { stop(); window.removeEventListener("keydown", stop); reduce.removeEventListener("change", stop); };
  }, [status, current, pending]);
  const context =
    status === "supplement"
      ? "Cần bổ sung thông tin"
      : status === "assigned"
        ? "Chờ người được giao nhận việc"
        : status === "budget_review"
          ? "Chờ phê duyệt chi phí xử lý"
          : status === "closed"
            ? "Đã hoàn tất quy trình"
            : pending
              ? "Đang xác nhận với hệ thống"
              : steps[current];
  return (
    <section
      className="workflow-journey"
      aria-label="Tiến trình xử lý hồ sơ"
      data-pending={pending}
      data-status={status}
      style={
        {
          "--journey-steps": steps.length,
        } as CSSProperties
      }
    >
      <div className="journey-heading">
        <span>
          <strong>
            {status === "closed" ? "Hồ sơ đã hoàn tất" : "Hành trình xử lý"}
          </strong>
          <small>{context}</small>
        </span>
        <span className="journey-position">
          {pending && (
            <IconLoader2
              size={16}
              className="journey-spinner"
              aria-hidden="true"
            />
          )}
          Bước {current + 1}
          <span> / {steps.length}</span>
        </span>
      </div>
      <div className="journey-body" ref={body}>
        <span className="journey-courier" ref={courier} aria-hidden="true" />
        <div className="journey-track" role="progressbar" aria-label="Tiến độ xử lý"
          aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={confirmed.current + 1}
          aria-valuetext={`Bước ${confirmed.current + 1} trên ${steps.length}: ${steps[confirmed.current]}`} aria-busy={pending}>
          <span ref={fill} className="journey-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <ol
          className="case-progress"
          aria-label="Tiến trình hồ sơ"
        >
          {steps.map((label, index) => {
            const Icon = icons[index]!;
            return (
              <li
                key={label}
                className={
                  index < current ? "done" : index === current ? "current" : ""
                }
                aria-current={index === current ? "step" : undefined}
              >
                <span className="progress-marker">
                  {index < current || status === "closed" ? (
                    <IconCheck size={19} aria-hidden="true" />
                  ) : (
                    <Icon size={21} aria-hidden="true" />
                  )}
                </span>
                <span>
                  {label}
                  <small>
                    {index < current
                      ? "Đã qua bước"
                      : index === current
                        ? "Hiện tại"
                        : "Chưa đến bước"}
                  </small>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      {handoff && <p className="journey-handoff"><IconCheck size={16} aria-hidden="true" />{handoff}</p>}
      {showHandoff && createPortal(
        <div className="handoff-notice">
          <IconCheck size={22} aria-hidden="true" />
          <div role="status"><strong>{handoff}</strong>{owner && <small>Phụ trách: {owner}</small>}</div>
          <button type="button" aria-label="Đóng thông báo chuyển bước" onClick={() => setShowHandoff(false)}><IconX size={18} aria-hidden="true" /></button>
        </div>, document.body,
      )}
    </section>
  );
}
