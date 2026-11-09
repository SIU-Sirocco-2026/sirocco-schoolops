// SPDX-License-Identifier: Apache-2.0
import { createContext, useContext, type ButtonHTMLAttributes } from "react";
import {
  IconArrowBackUp,
  IconCheck,
  IconClipboardCheck,
  IconDeviceFloppy,
  IconLoader2,
  IconRefresh,
  IconSend,
  IconUserCheck,
  IconUpload,
} from "@tabler/icons-react";

export const ActionFeedback = createContext<{
  pending: string | null;
  completed: string | null;
}>({ pending: null, completed: null });

/** Feedback follows the real request. The focused button stays mounted. */
export function ActionButton({
  action,
  children,
  pending,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  action: string;
  children: string;
  pending?: boolean;
}) {
  const feedback = useContext(ActionFeedback);
  const saving = action.startsWith("save") || action.startsWith("set_");
  const loading = pending ?? feedback.pending === action;
  const complete = !loading && feedback.completed === action;
  const pendingLabel = saving ? "Đang lưu…" : "Đang gửi…";
  const successLabel = saving ? "Đã lưu" : "Đã xác nhận";
  const Icon = loading
    ? IconLoader2
    : complete
      ? IconCheck
      : saving
        ? IconDeviceFloppy
        : action.includes("return") || action.includes("reject")
          ? IconArrowBackUp
          : action.includes("approve")
            ? IconClipboardCheck
            : ["assign", "receive", "claim_intake"].includes(action)
              ? IconUserCheck
              : action === "upload"
                ? IconUpload
                : IconSend;
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      data-action={action}
      data-feedback={loading ? "pending" : complete ? "success" : "idle"}
      className={`${props.className || "button primary"} feedback-button`}
    >
      <span
        className="feedback-icon"
        key={loading ? "pending" : complete ? "success" : "idle"}
        aria-hidden="true"
      >
        <Icon size={18} />
      </span>
      <span className="feedback-label">
        {[children, pendingLabel, successLabel].map((label) => (
          <span className="feedback-size" aria-hidden="true" key={label}>
            {label}
          </span>
        ))}
        <span
          className="feedback-text"
          key={loading ? "pending" : complete ? "success" : "idle"}
        >
          {loading ? pendingLabel : complete ? successLabel : children}
        </span>
      </span>
    </button>
  );
}

export function RefreshButton({
  label,
  busy = false,
  busyLabel,
  disabled,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  busy?: boolean;
  busyLabel?: string;
}) {
  const accessibleLabel = busy && busyLabel ? busyLabel : label;
  return (
    <button
      {...props}
      type="button"
      className="button secondary refresh-tool"
      aria-label={accessibleLabel}
      title={accessibleLabel}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
    >
      <IconRefresh size={19} aria-hidden="true" />
    </button>
  );
}
