// SPDX-License-Identifier: Apache-2.0
import { createHash } from "node:crypto";
import { Router, type Request } from "express";
import type pg from "pg";
import { z } from "zod";
import { HttpError } from "./errors.js";

export const accountRoles = ["reporter", "coordinator", "technician", "approver", "admin", "safety_reporter", "safety_officer"] as const;
export type CoreAccount = { id: string; subjectId: string | null; issuer: string; username: string; displayName: string; email: string; roles: string[]; enabled: boolean; revision: number; requestId: string; state: "pending" | "ready" };
export type AccountCore = { call<T>(token: string, path: string, body?: unknown): Promise<T> };
export class AccountCoreClient implements AccountCore {
  constructor(private environment: Record<string, string | undefined> = process.env) {}
  async call<T>(token: string, path: string, body?: unknown): Promise<T> {
    const base = this.environment.CORE_API_URL;
    if (!base || this.environment.CORE_CONTRACT_VERSION !== "2.0" || !this.environment.CORE_CONNECTOR_TOKEN) throw new HttpError(503, "ACCOUNT_CORE_REQUIRED", "Quản lý tài khoản cần kết nối Sirocco Core phiên bản 2.0.");
    const url = new URL(base);
    if (url.pathname !== "/api/core/connector" || url.username || url.password || url.search || url.hash || !["https:", "http:"].includes(url.protocol)) throw new HttpError(503, "ACCOUNT_CORE_CONFIGURATION", "Cấu hình Core chưa hợp lệ.");
    let response: Response;
    try {
      response = await fetch(url.origin + "/api/identity-admin" + path, {
        method: body === undefined ? "GET" : "POST", redirect: "error", signal: AbortSignal.timeout(45000),
        headers: { Authorization: token, "X-Core-Connector": this.environment.CORE_CONNECTOR_TOKEN, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new HttpError(503, "ACCOUNT_CORE_UNAVAILABLE", "Chưa xác nhận được kết quả tại Core. Tài khoản đang đồng bộ được giữ khóa; dùng Đồng bộ lại để tiếp tục."); }
    if (!response.ok) {
      let error: { code?: string; message?: string } = {};
      try { error = (await response.json()).error || {}; } catch { /* Never expose proxy HTML or credentials. */ }
      const messages: Record<string, string> = {
        IDENTITY_NOT_CONFIGURED: "Core chưa được cấu hình dịch vụ quản lý danh tính.",
        CONNECTOR_SCOPE_DENIED: "Kết nối SchoolOps chưa được Core cấp quyền quản lý tài khoản.",
        INVALID_CONNECTOR: "Kết nối SchoolOps chưa được Core xác thực. Kiểm tra cấu hình connector.",
        ACCOUNT_CORE_AUTH_MISMATCH: "Core chưa xác thực được phiên đăng nhập từ SchoolOps. Kiểm tra cấu hình issuer/audience hoặc đăng nhập lại.",
        IDENTITY_ADMIN_REQUIRED: "Mục này cần quyền quản trị Core. Hãy liên hệ người vận hành để được cấp quyền Core, sau đó thử lại.",
        CORE_MEMBERSHIP_REQUIRED: "Tài khoản chưa được cấp hoặc đã bị thu hồi quyền quản trị Core. Hãy liên hệ người vận hành để được cấp quyền Core, sau đó thử lại.",
        ACCOUNT_NOT_MANAGED: "Tài khoản chưa thuộc luồng quản lý Core này.",
        ACCOUNT_CORE_UNAVAILABLE: "Core chưa hỗ trợ hoặc chưa sẵn sàng cho dịch vụ quản lý tài khoản.",
        IDENTITY_USERNAME_EXISTS: "Tên đăng nhập hoặc email đã tồn tại tại Core. Không tự liên kết vào tài khoản có sẵn.",
        INITIAL_PASSWORD_REQUIRED: "Danh tính chưa được tạo. Nhập mật khẩu ban đầu để đồng bộ tiếp.",
        STALE_ACCOUNT: "Tài khoản đã thay đổi hoặc đang đồng bộ. Tải lại trước khi lưu.",
        IDENTITY_BINDING_CONFLICT: "Không xác minh được liên kết danh tính. Tài khoản được giữ khóa để kiểm tra.",
        IDENTITY_INPUT_REJECTED: "Core từ chối dữ liệu. Kiểm tra thông tin và chính sách mật khẩu.",
      };
      // Giữ đúng ngữ nghĩa HTTP: 403 cho thiếu quyền Core của người dùng, 404 cho bản ghi không thuộc luồng quản lý,
      // và 503 cho lỗi cấu hình/kết nối giữa SchoolOps và Core.
      const rawCode = error.code && /^[A-Z_]{1,80}$/.test(error.code) ? error.code : undefined;
      let code = rawCode || "ACCOUNT_CORE_ERROR";
      let status = response.status;
      if (response.status === 403 && rawCode === "MEMBERSHIP_DISABLED") {
        code = "CORE_MEMBERSHIP_REQUIRED";
        status = 403;
      } else if (response.status === 403 && rawCode === "IDENTITY_ADMIN_REQUIRED") {
        status = 403;
      } else if (response.status === 404 && rawCode === "ACCOUNT_NOT_MANAGED") {
        status = 404;
      } else if (response.status === 401 && (rawCode === "INVALID_TOKEN" || rawCode === "UNAUTHENTICATED")) {
        code = "ACCOUNT_CORE_AUTH_MISMATCH";
        status = 503;
      } else if (response.status === 401 || response.status === 403) {
        status = 503;
      } else if (response.status === 404) {
        code = "ACCOUNT_CORE_UNAVAILABLE";
        status = 503;
      }
      throw new HttpError(status, code, messages[code] || "Core chưa hoàn tất đồng bộ tài khoản. Giữ yêu cầu hiện tại và thử đồng bộ lại.");
    }
    return await response.json() as T;
  }
}
export async function accountAdminMigration(db: pg.PoolClient) {
  await db.query(`CREATE TABLE IF NOT EXISTS account_provisioning (
    request_id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES memberships(subject_id),
    input jsonb NOT NULL, request_hash text NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','done','failed')),
    account_id uuid, result jsonb, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz);
    CREATE TABLE IF NOT EXISTS managed_accounts (
      core_id uuid PRIMARY KEY, subject_id uuid NOT NULL UNIQUE REFERENCES memberships(subject_id),
      issuer text NOT NULL, core_revision integer NOT NULL, request_id uuid NOT NULL REFERENCES account_provisioning(request_id));`);
}
const inputSchema = z.object({
  requestId: z.uuid(), accountId: z.uuid().optional(), revision: z.number().int().positive().optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/).refine(s => !s.startsWith("service-account-")),
  displayName: z.string().trim().min(2).max(160), email: z.email().max(254),
  password: z.string().min(12).max(128).optional(), roles: z.array(z.enum(accountRoles)).min(1).max(accountRoles.length),
  teamIds: z.array(z.string().min(1).max(100)).max(30), enabled: z.boolean(), reason: z.string().trim().min(5).max(500),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.roles).size !== v.roles.length || new Set(v.teamIds).size !== v.teamIds.length) ctx.addIssue({ code: "custom", message: "Duplicate role/team" });
  const needsTeam = v.roles.some(r => ["coordinator", "technician"].includes(r));
  if (needsTeam !== (v.teamIds.length > 0)) ctx.addIssue({ code: "custom", message: "Coordinator/technician need teams; other roles must not have teams" });
  if (v.accountId && (!v.revision || v.password)) ctx.addIssue({ code: "custom", message: "Existing account requires revision and cannot change credentials" });
});
type Input = z.infer<typeof inputSchema>;
type Stored = { request_id: string; actor_id: string; input: Omit<Input, "password">; request_hash: string; state: "pending" | "done" | "failed"; result: unknown; account_id: string | null };
const fingerprint = (input: Omit<Input, "password">) => createHash("sha256").update(JSON.stringify({ ...input, roles: [...input.roles].sort(), teamIds: [...input.teamIds].sort() })).digest("hex");

export function accountAdminRouter(pool: pg.Pool, core: AccountCore = new AccountCoreClient(), expectedIssuer = process.env.OIDC_ISSUER): Router {
  const router = Router();
  router.use((_req, res, next) => {
    if (!res.locals.principal?.roles.includes("admin")) throw new HttpError(403, "ACCOUNT_ADMIN_REQUIRED", "Cần quyền quản trị để quản lý tài khoản.");
    res.set("Cache-Control", "no-store"); next();
  });
  const token = (req: Request) => req.header("Authorization") || "";
  router.get("/", async (req, res) => {
    const remote = await core.call<{ items: CoreAccount[]; issuer: string; provider: string; available: boolean }>(token(req), "/accounts");
    if (remote.issuer !== expectedIssuer) throw new HttpError(503, "ACCOUNT_ISSUER_MISMATCH", "Issuer Core không khớp cấu hình xác thực SchoolOps.");
    const [members, teams, operations, events] = await Promise.all([
      pool.query("SELECT m.subject_id AS id,m.username,m.display_name AS name,m.roles,m.enabled,a.core_id,a.core_revision,a.issuer,coalesce((SELECT array_agg(team_id ORDER BY team_id) FROM team_members WHERE subject_id=m.subject_id),'{}') AS team_ids FROM memberships m LEFT JOIN managed_accounts a ON a.subject_id=m.subject_id ORDER BY m.display_name LIMIT 500"),
      pool.query("SELECT id,name FROM teams ORDER BY name,id"),
      pool.query<Stored>("SELECT * FROM account_provisioning WHERE state='pending' ORDER BY created_at"),
      pool.query("SELECT e.id::text,e.entity_id AS account_id,e.actor_id,m.display_name AS actor,e.reason,e.next_value AS data,e.created_at FROM campus_events e JOIN memberships m ON m.subject_id=e.actor_id WHERE e.entity_type='managed_account' ORDER BY e.id DESC LIMIT 50"),
    ]);
    const items = remote.items.map(account => {
      const member = members.rows.find(m => m.id === account.subjectId);
      const pending = operations.rows.find(o => o.account_id === account.id || o.request_id === account.requestId);
      const linked = member?.core_id === account.id && member?.issuer === remote.issuer;
      const roleMatch = member && JSON.stringify([...member.roles].sort()) === JSON.stringify([...account.roles].sort());
      return { ...account, teamIds: member?.team_ids || [], linked: !!linked,
        syncState: !pending && account.state === "ready" && linked && roleMatch && member.enabled === account.enabled ? "ready" : "pending",
        pendingRequestId: pending?.request_id, pendingInput: pending?.input };
    });
    res.json({ items, existingMembers: members.rows.filter(m => !m.core_id).map(m => ({ id: m.id, username: m.username, name: m.name, roles: m.roles, enabled: m.enabled })), teams: teams.rows, roles: accountRoles, events: events.rows,
      pending: operations.rows.filter(o => !items.some(a => a.pendingRequestId === o.request_id)).map(o => ({ requestId: o.request_id, input: o.input })), connection: { provider: remote.provider, issuer: remote.issuer, verified: true } });
  });
  const preEffectCoreDenials = new Set([
    "IDENTITY_ADMIN_REQUIRED",
    "CORE_MEMBERSHIP_REQUIRED",
    "CONNECTOR_SCOPE_DENIED",
    "INVALID_CONNECTOR",
    "IDENTITY_NOT_CONFIGURED",
    "ACCOUNT_CORE_AUTH_MISMATCH",
    "ACCOUNT_CORE_REQUIRED",
    "ACCOUNT_CORE_CONFIGURATION",
    "ACCOUNT_NOT_MANAGED",
    "ACCOUNT_SELF_CHANGE",
    "STALE_ACCOUNT",
    "ACCOUNT_IDENTITY_IMMUTABLE",
  ]);
  async function apply(req: Request, actor: string, raw: unknown, retry = false) {
    const db = await pool.connect();
    let transaction = false;
    let currentRequest: string | undefined;
    let createdOperation = false;
    let lockedTargetSubjectId: string | undefined;
    let restoreTargetEnabled = false;
    let prepareSucceeded = false;
    try {
      await db.query("SELECT pg_advisory_lock(731049)");
      if (!(await db.query("SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled AND 'admin'=ANY(roles)", [actor])).rowCount) throw new HttpError(403, "ACCOUNT_ADMIN_REQUIRED", "Quyền quản trị đã thay đổi.");
      let input: Input;
      if (retry) {
        const r = z.object({ requestId: z.uuid(), password: z.string().min(12).max(128).optional() }).strict().parse(raw);
        const operation = (await db.query<Stored>("SELECT * FROM account_provisioning WHERE request_id=$1", [r.requestId])).rows[0];
        if (!operation) throw new HttpError(404, "ACCOUNT_REQUEST_NOT_FOUND", "Không tìm thấy yêu cầu cần đồng bộ.");
        input = inputSchema.parse({ ...operation.input, ...(r.password ? { password: r.password } : {}) });
      } else input = inputSchema.parse(raw);
      const { password, ...safe } = input;
      currentRequest = input.requestId;
      let operation = (await db.query<Stored>("SELECT * FROM account_provisioning WHERE request_id=$1", [input.requestId])).rows[0];
      if (operation && operation.request_hash !== fingerprint(safe)) throw new HttpError(409, "ACCOUNT_REQUEST_CONFLICT", "Yêu cầu đã dùng cho dữ liệu khác. Tải lại trạng thái.");
      if (operation?.state === "done") return operation.result;
      if (operation?.state === "failed") throw new HttpError(409, "ACCOUNT_REQUEST_FAILED", "Yêu cầu đã bị từ chối. Tạo yêu cầu mới với thông tin đã sửa.");
      if (input.teamIds.length !== (await db.query("SELECT id FROM teams WHERE id=ANY($1::text[])", [input.teamIds])).rowCount) throw new HttpError(400, "ACCOUNT_TEAM_INVALID", "Có tổ không tồn tại. Tải lại danh sách tổ.");
      if (input.accountId) {
        const current = (await db.query("SELECT a.*,m.username,m.display_name,m.roles,m.enabled FROM managed_accounts a JOIN memberships m ON m.subject_id=a.subject_id WHERE a.core_id=$1", [input.accountId])).rows[0];
        if (!current) throw new HttpError(404, "ACCOUNT_NOT_MANAGED", "Tài khoản chưa thuộc luồng quản lý Core này.");
        if (current.subject_id === actor) throw new HttpError(409, "ACCOUNT_SELF_CHANGE", "Không tự thay đổi quyền hoặc khóa tài khoản đang sử dụng.");
        if (current.username !== input.username || current.display_name !== input.displayName) throw new HttpError(400, "ACCOUNT_IDENTITY_IMMUTABLE", "Không thay đổi danh tính khi phân quyền.");
        if (!operation && current.core_revision !== input.revision) throw new HttpError(409, "STALE_ACCOUNT", "Tài khoản đã thay đổi. Tải lại trước khi lưu.");
        if (!operation && (await db.query("SELECT 1 FROM account_provisioning WHERE account_id=$1 AND state='pending'", [input.accountId])).rowCount) throw new HttpError(409, "ACCOUNT_SYNC_PENDING", "Tài khoản có yêu cầu đang đồng bộ. Hoàn tất yêu cầu đó trước.");
        if (!operation && current.enabled && current.roles.includes("admin") && (!input.enabled || !input.roles.includes("admin")) && (await db.query("SELECT 1 FROM memberships WHERE enabled AND 'admin'=ANY(roles) AND subject_id<>$1 LIMIT 1", [current.subject_id])).rowCount === 0) throw new HttpError(409, "LAST_ADMIN", "Không thể thu hồi quản trị viên hoạt động cuối cùng.");
        lockedTargetSubjectId = current.subject_id;
        restoreTargetEnabled = Boolean(current.enabled);
      } else if (!operation && !password) throw new HttpError(400, "INITIAL_PASSWORD_REQUIRED", "Nhập mật khẩu ban đầu tối thiểu 12 ký tự.");
      await db.query("BEGIN"); transaction = true;
      if (!operation) {
        operation = (await db.query<Stored>("INSERT INTO account_provisioning(request_id,actor_id,input,request_hash,account_id) VALUES($1,$2,$3,$4,$5) RETURNING *", [input.requestId, actor, JSON.stringify(safe), fingerprint(safe), input.accountId || null])).rows[0]!;
        createdOperation = true;
      }
      if (input.accountId) await db.query("UPDATE memberships SET enabled=false WHERE subject_id=(SELECT subject_id FROM managed_accounts WHERE core_id=$1)", [input.accountId]);
      await db.query("COMMIT"); transaction = false;
      const { teamIds, ...coreInput } = input;
      let account = await core.call<CoreAccount>(token(req), "/accounts/prepare", coreInput);
      prepareSucceeded = true;
      if (account.issuer !== expectedIssuer || !account.subjectId || !z.uuid().safeParse(account.subjectId).success || account.requestId !== input.requestId || account.username !== input.username || JSON.stringify([...account.roles].sort()) !== JSON.stringify([...input.roles].sort())) throw new HttpError(503, "ACCOUNT_BINDING_INVALID", "Core trả về liên kết danh tính chưa hợp lệ. Không kích hoạt tài khoản.");
      await db.query("BEGIN"); transaction = true;
      await db.query("SELECT pg_advisory_xact_lock(731043)");
      const existing = (await db.query("SELECT m.subject_id,a.core_id FROM memberships m LEFT JOIN managed_accounts a ON a.subject_id=m.subject_id WHERE m.subject_id=$1 OR m.username=$2", [account.subjectId, account.username])).rows;
      if (existing.some(r => r.subject_id !== account.subjectId || r.core_id !== account.id)) throw new HttpError(409, "ACCOUNT_BINDING_CONFLICT", "Danh tính đã liên kết với membership khác. Không ghi đè.");
      const bindings = (await db.query("SELECT member_id FROM identity_bindings WHERE subject_id=$1 AND issuer=$2", [account.subjectId, account.issuer])).rows;
      if (bindings.some(r => r.member_id !== account.subjectId)) throw new HttpError(409, "ACCOUNT_BINDING_CONFLICT", "Issuer và danh tính đang trỏ tới membership khác.");
      await db.query("INSERT INTO memberships(subject_id,username,display_name,roles,enabled) VALUES($1,$2,$3,$4,false) ON CONFLICT(subject_id) DO UPDATE SET roles=excluded.roles,enabled=false", [account.subjectId, account.username, account.displayName, account.roles]);
      await db.query("INSERT INTO identity_bindings(subject_id,issuer,member_id) VALUES($1,$2,$1) ON CONFLICT(issuer,subject_id) DO NOTHING", [account.subjectId, account.issuer]);
      await db.query("INSERT INTO managed_accounts(core_id,subject_id,issuer,core_revision,request_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(core_id) DO UPDATE SET core_revision=excluded.core_revision,request_id=excluded.request_id", [account.id, account.subjectId, account.issuer, account.revision, input.requestId]);
      await db.query("DELETE FROM team_members WHERE subject_id=$1", [account.subjectId]);
      for (const team of teamIds) await db.query("INSERT INTO team_members(team_id,subject_id) VALUES($1,$2)", [team, account.subjectId]);
      await db.query("UPDATE account_provisioning SET account_id=$2 WHERE request_id=$1", [input.requestId, account.id]);
      await db.query("COMMIT"); transaction = false;
      const prepared = account;
      account = await core.call<CoreAccount>(token(req), "/accounts/complete", { accountId: account.id, requestId: input.requestId });
      if (account.state !== "ready" || account.id !== prepared.id || account.subjectId !== prepared.subjectId || account.revision !== prepared.revision || account.username !== prepared.username || JSON.stringify([...account.roles].sort()) !== JSON.stringify([...input.roles].sort()) || account.issuer !== expectedIssuer || account.requestId !== input.requestId || account.enabled !== input.enabled) throw new HttpError(503, "ACCOUNT_CORE_NOT_READY", "Core chưa xác nhận kích hoạt. Membership SchoolOps vẫn bị khóa.");
      const result = { ...account, teamIds, linked: true, syncState: "ready" };
      await db.query("BEGIN"); transaction = true;
      await db.query("UPDATE memberships SET enabled=$2 WHERE subject_id=$1", [account.subjectId, account.enabled]);
      await db.query("UPDATE account_provisioning SET state='done',result=$2,completed_at=now() WHERE request_id=$1", [input.requestId, JSON.stringify(result)]);
      await db.query("INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'managed_account',$2,$3,$4,$5)", [actor, account.id, JSON.stringify({ requestId: input.requestId }), JSON.stringify({ requestId: input.requestId, username: account.username, roles: account.roles, enabled: account.enabled, teamIds, coreRevision: account.revision, issuer: account.issuer }), input.reason]);
      await db.query("COMMIT"); transaction = false;
      return result;
    } catch (e) {
      if (transaction) { await db.query("ROLLBACK"); transaction = false; }
      if (currentRequest && !prepareSucceeded && createdOperation && e instanceof HttpError && preEffectCoreDenials.has(e.code)) {
        // Core từ chối trước mọi thay đổi danh tính: hoàn tác khóa tạm và xóa bản ghi pending mới chèn.
        await db.query("BEGIN"); transaction = true;
        if (lockedTargetSubjectId && restoreTargetEnabled) await db.query("UPDATE memberships SET enabled=true WHERE subject_id=$1", [lockedTargetSubjectId]);
        await db.query("DELETE FROM account_provisioning WHERE request_id=$1 AND state='pending'", [currentRequest]);
        await db.query("COMMIT"); transaction = false;
      } else if (currentRequest && e instanceof HttpError && e.code === "IDENTITY_USERNAME_EXISTS") {
        await db.query("UPDATE account_provisioning SET state='failed' WHERE request_id=$1 AND state='pending'", [currentRequest]);
      }
      throw e;
    } finally {
      if (transaction) await db.query("ROLLBACK");
      await db.query("SELECT pg_advisory_unlock(731049)"); db.release();
    }
  }
  router.post("/", async (req, res) => res.json(await apply(req, res.locals.principal.id, req.body)));
  router.post("/retry", async (req, res) => res.json(await apply(req, res.locals.principal.id, req.body, true)));
  return router;
}
