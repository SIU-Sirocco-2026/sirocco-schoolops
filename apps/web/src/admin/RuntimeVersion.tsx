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
    <section className="adm-runtime-strip" aria-label="Phiên bản hệ thống">
      {resource.error ? (
        <ErrorState
          error={resource.error}
          retry={() => void resource.refresh()}
        />
      ) : !runtime ? (
        <LoadingState />
      ) : (
        <>
          <div className="adm-runtime-row">
            <span className="adm-runtime-title">Phiên bản hệ thống</span>
            <div className="adm-runtime-items">
              <div className="adm-runtime-item">
                <span>Sirocco Core</span>
                <StatusBadge
                  tone={runtime.core.status === "connected" ? "good" : "warn"}
                  dot
                >
                  {runtime.core.status === "connected"
                    ? runtime.core.version
                    : runtime.core.status === "unconfigured"
                      ? "Chưa cấu hình kết nối"
                      : "Chưa đọc được phiên bản"}
                </StatusBadge>
              </div>
              <div className="adm-runtime-item">
                <span>SchoolOps</span>
                <StatusBadge>{runtime.schoolops.version}</StatusBadge>
              </div>
            </div>
          </div>
          <details className="adm-technical adm-runtime-details">
            <summary>Mã nguồn đang chạy</summary>
            <div className="adm-runtime-revisions">
              <p>
                Core: <code>{runtime.core.sourceRevision || "unknown"}</code>
              </p>
              <p>
                SchoolOps: <code>{runtime.schoolops.sourceRevision}</code>
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
