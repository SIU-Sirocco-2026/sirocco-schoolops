// SPDX-License-Identifier: Apache-2.0
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { ErrorState, LoadingState, Panel, StatusBadge } from "./components.js";
import { useAdminResource } from "./data.js";

type Runtime = {
  schoolops: { version: string; sourceRevision: string };
  core: {
    status: "connected" | "unconfigured" | "unavailable";
    version?: string;
    sourceRevision?: string;
  };
};

export function RuntimeVersion({
  request,
  revision,
}: {
  request: WorkspaceRequest;
  revision: number;
}) {
  const resource = useAdminResource<Runtime>(
    request,
    "/api/operations/runtime",
    revision,
    true,
  );
  const runtime = resource.data;
  return (
    <Panel title="Phiên bản hệ thống">
      {resource.error ? (
        <ErrorState
          error={resource.error}
          retry={() => void resource.refresh()}
        />
      ) : !runtime ? (
        <LoadingState />
      ) : (
        <>
          <div className="adm-two-columns">
            <div>
              <h3>Sirocco Core</h3>
              <StatusBadge
                tone={runtime.core.status === "connected" ? "good" : "warn"}
              >
                {runtime.core.status === "connected"
                  ? runtime.core.version
                  : runtime.core.status === "unconfigured"
                    ? "Chưa cấu hình kết nối"
                    : "Chưa đọc được phiên bản"}
              </StatusBadge>
              <p>Phiên bản do dịch vụ Core đang kết nối cung cấp.</p>
            </div>
            <div>
              <h3>SchoolOps</h3>
              <StatusBadge>{runtime.schoolops.version}</StatusBadge>
              <p>Phiên bản ứng dụng đang phục vụ giao diện này.</p>
            </div>
          </div>
          <details className="adm-technical">
            <summary>Mã nguồn đang chạy</summary>
            <p>
              Core: <code>{runtime.core.sourceRevision || "unknown"}</code>
            </p>
            <p>
              SchoolOps: <code>{runtime.schoolops.sourceRevision}</code>
            </p>
          </details>
        </>
      )}
    </Panel>
  );
}
