// SPDX-License-Identifier: Apache-2.0
import { useRef } from "react";
import { IconFilePlus, IconTool, IconCircleCheck, IconAlertTriangle } from "@tabler/icons-react";
import { useProgressFill } from "./scene-motion.js";

export function TaskProgress({ status }: { status: string }) {
  const step = status === "completed" ? 2 : status === "starting" ? 0 : 1;
  const fill = useRef<HTMLSpanElement>(null);
  useProgressFill(fill, step / 2);
  const labels = ["Khởi tạo", status === "needs_reconciliation" ? "Cần đối soát" : "Kỹ thuật xử lý", "Hoàn tất"];
  const icons = [IconFilePlus, status === "needs_reconciliation" ? IconAlertTriangle : IconTool, IconCircleCheck];
  return <div className="task-journey" aria-label="Tiến trình nhiệm vụ kiểm tra">
    <div className="task-journey-track" role="progressbar" aria-label="Tiến độ nhiệm vụ" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step + 1} aria-valuetext={labels[step]}>
      <span ref={fill} style={{ transform: `scaleX(${step / 2})` }} />
    </div>
    <ol>{labels.map((label, index) => { const Icon = icons[index]!; return <li key={label} data-reached={index <= step} aria-current={index === step ? "step" : undefined}>
      <Icon size={19} aria-hidden="true" /><span>{label}</span>
    </li>; })}</ol>
  </div>;
}
