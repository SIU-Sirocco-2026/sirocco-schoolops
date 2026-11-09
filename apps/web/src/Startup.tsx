// SPDX-License-Identifier: Apache-2.0
import type { Institution } from "./Campus.js";

type Brand = { code: string; title: string; markUrl: string };
const cacheKey = "schoolops:startup-brand:v1";

export function startupBrand(institution: Institution): Brand {
  return {
    code: institution.branding?.code || "schoolops",
    title: institution.branding?.code === "siu" ? "SIU SchoolOps" : "SchoolOps",
    markUrl: institution.branding?.markUrl || "/brand/schoolops-mark.png",
  };
}

/** Only public identity is retained. Session, roles and records never enter this cache. */
export function readStartupBrand(): Brand | null {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (saved && typeof saved.savedAt === "number" && Date.now() >= saved.savedAt && Date.now() - saved.savedAt < 86400000 &&
      typeof saved.code === "string" && saved.code.length <= 40 &&
      typeof saved.title === "string" && saved.title.length <= 100 &&
      typeof saved.markUrl === "string" && /^\/brand\/[\w./-]+$/.test(saved.markUrl))
      return { code: saved.code, title: saved.title, markUrl: saved.markUrl };
  } catch { /* Storage may be unavailable; use a neutral startup until the profile arrives. */ }
  return null;
}

export function saveStartupBrand(institution: Institution) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify({ ...startupBrand(institution), savedAt: Date.now() }));
  } catch { /* Startup still works when storage is disabled. */ }
}

export function Startup({ brand, error }: { brand: Brand | null; error: string }) {
  return (
    <div className="workspace-modern startup-workspace" data-institution={brand?.code}>
      <main className="startup-card" aria-labelledby="startup-title" aria-busy={!error}>
        <div className="startup-brand">
          {brand ? <img src={brand.markUrl} width="56" height="56" alt="" />
            : <span className="startup-mark-placeholder" aria-hidden="true" />}
          <h1 id="startup-title">{brand?.title || "Cổng vận hành trường học"}</h1>
        </div>
        {error ? <>
          <p role="alert">{error}</p>
          <button className="button primary startup-retry" type="button" onClick={() => window.location.reload()}>Thử kết nối lại</button>
        </> : <>
          <p role="status">Đang khôi phục phiên đăng nhập…</p>
          <div className="startup-skeleton" aria-hidden="true"><span /><span /><span /></div>
        </>}
      </main>
    </div>
  );
}
