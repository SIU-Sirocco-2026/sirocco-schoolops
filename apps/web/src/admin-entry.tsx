// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Keycloak from "keycloak-js";
import "@tabler/core/dist/css/tabler.min.css";
import "./workspace.css";
import "./g01-workspace.css";
import "./motion.css";
import "./glass-workspace.css";
import "./liquid-campus.css";
import "./siu.css";
import "./operations.css";
import "./visual-system.css";
import "./admin/admin.css";
import { authenticatedRequest } from "./http.js";
import type { Institution } from "./Campus.js";
import { AdminWorkspace, type AdminUser } from "./admin/AdminWorkspace.js";
import { ErrorState, LoadingState } from "./admin/components.js";

let session: Keycloak;
const request = authenticatedRequest(() => session);
function AdminEntry() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [enabledPacks, setEnabledPacks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const [configResponse, institutionResponse] = await Promise.all([fetch("/api/config"), fetch("/api/institution")]);
        if (!configResponse.ok || !institutionResponse.ok) throw new Error("Chưa kết nối được hệ thống. Hãy thử tải lại.");
        const [config, profile] = await Promise.all([configResponse.json(), institutionResponse.json()]);
        if (!current) return;
        setInstitution(profile);
        document.title = `${profile.shortName || "SchoolOps"} · Quản trị`;
        session = new Keycloak(config.auth);
        const authenticated = await session.init({ onLoad: "check-sso", pkceMethod: "S256", checkLoginIframe: false });
        if (authenticated) {
          const [me, configuration] = await Promise.all([request<{ user: AdminUser }>("/api/me"), request<{ enabledPacks: string[] }>("/api/schoolops/config")]);
          if (current) { setUser(me.user); setEnabledPacks(configuration.enabledPacks); }
        }
      } catch (e) { if (current) setError((e as Error).message); }
      finally { if (current) setLoading(false); }
    })();
    return () => { current = false; };
  }, []);
  if (loading) return <div className="admin-app adm-auth-screen"><LoadingState /></div>;
  if (error) return <div className="admin-app adm-auth-screen"><ErrorState error={error} retry={() => window.location.reload()} /></div>;
  if (!user) return <div className="admin-app adm-auth-screen"><div className="adm-auth-card">{institution?.branding?.logoUrl && <img className="adm-login-logo" src={institution.branding.logoUrl} alt={institution.shortName} />}<p className="adm-eyebrow">QUẢN TRỊ SCHOOLOPS</p><h1>Không gian quản trị</h1><p>Theo dõi vận hành, quản lý người nhận email và cấu hình gói nghiệp vụ.</p><button className="adm-button adm-primary" onClick={() => void session.login({ redirectUri: window.location.href })}>Đăng nhập quản trị</button><a href="/">Về giao diện hiện tại</a></div></div>;
  return <AdminWorkspace request={request} user={user} institution={institution} enabledPacks={enabledPacks} logout={() => void session.logout({ redirectUri: window.location.origin + "/admin.html" })} />;
}
createRoot(document.getElementById("root")!).render(<AdminEntry />);
