<!-- SPDX-License-Identifier: Apache-2.0 -->

<div align="center">

<img src="docs/media/sirocco-schoolops-v0.2.4-banner.png" alt="Sirocco SchoolOps Banner" width="100%" />

<h3>Open-source campus facility operations (G01), ACL-isolated safety case handling (G03), and SIU administration portal built on Sirocco Core.</h3>

<p>
  <a href="README.md">Tiếng Việt</a> · <strong>English</strong>
</p>

<p>
  <a href="https://schoolops.salgo.io.vn"><img src="https://img.shields.io/badge/Live_Demo-schoolops.salgo.io.vn-8A1538?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.4"><img src="https://img.shields.io/badge/Release-v0.2.4-6A142D?style=flat-square" alt="Release v0.2.4" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4"><img src="https://img.shields.io/badge/Sirocco_Core-v0.2.4-0B556B?style=flat-square" alt="Sirocco Core v0.2.4" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-1F6FEB?style=flat-square" alt="Apache-2.0" /></a>
  <a href="DATA_LICENSE.md"><img src="https://img.shields.io/badge/Data_License-CC_BY_4.0-0E7490?style=flat-square" alt="Data License CC BY 4.0" /></a>
  <img src="https://img.shields.io/badge/Playwright_E2E-55%2F55_passed-1F883D?style=flat-square" alt="Playwright E2E 55/55" />
  <img src="https://img.shields.io/badge/Stack-React_19_%2B_Express_%2B_PostgreSQL-334155?style=flat-square" alt="Stack" />
</p>

</div>

---

**Sirocco SchoolOps** is an open-source campus operations application developed by team **SIU Sirocco** for OLP Open-Source Software 2026 (**DX-OS Open-Core**). SchoolOps owns its React 19 UI, Express API, domain rules, and PostgreSQL database while delegating SSO identity, BPMN workflow execution, structured records, and ClamAV-quarantined file storage over HTTP to [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core).

## Live Demo

- Sirocco Core Landing Page: [core.salgo.io.vn](https://core.salgo.io.vn)
- SchoolOps Web Portal: [schoolops.salgo.io.vn](https://schoolops.salgo.io.vn)
- SchoolOps Admin Portal: [schoolops.salgo.io.vn/admin.html](https://schoolops.salgo.io.vn/admin.html)
- Companion App sharing the same Core ([Eco-Track](https://github.com/SIU-Sirocco-2025/Eco-Track)): [ecotrack.salgo.io.vn](https://ecotrack.salgo.io.vn)

## Product Walkthrough

<div align="center">
  <img src="docs/media/schoolops-walkthrough.gif" alt="Walkthrough of G01, G03, and Administration views in Sirocco SchoolOps" width="96%" />
</div>

<details>
<summary>Desktop &amp; Mobile (390×844) operational UI showcase</summary>

<div align="center">
  <img src="docs/media/sirocco-schoolops-v0.2.4-showcase.png" alt="Sirocco SchoolOps Desktop and Mobile 390x844 showcase" width="100%" />
</div>

</details>

## Core Modules

| Module | Operational Scope | Technical Guarantees |
| --- | --- | --- |
| **G01 · Facility Operations** | Incident reporting from catalog or classroom QR (`/?view=g01&room=<id>`), triage/clarification, technician assignment, evidence upload, and 6-step acceptance. | Supports return-for-info and rework loops; pins `X-Task-Id` per cycle; blocks approval until ClamAV issues a clean receipt (`VerifiedScanReceipt`); pins workflow version (`G01 v4`) per active case. |
| **G03 · Restricted Safety** | Intake and handling of sensitive safety reports with per-case ACL isolation. | Explicit per-case ACL blocks G01 users and `admin` even with a direct case ID; logs every view and file download in `access log` without storing sensitive payloads. |
| **Admin Portal (`/admin.html`)** | System health, queue monitoring, workflow pack lifecycle, G01 intake/SLA settings, email recipients, and self-service **My Email** preferences. | Unified **architectural square-corner WCAG AA** admin shell (retaining controlled translucency on `.sidebar`/`.topbar`); two-tier account provisioning via Core ([ACCOUNT-ADMIN.md](docs/ACCOUNT-ADMIN.md)) with durable `requestId` intents, strict separation between SchoolOps `admin` and Core identity admin (`HTTP 403` scoped to account management), and rollback on pre-effect denials. |
| **SIU Campus Catalog** | Campus, building, floor, room, and equipment catalog with previewed CSV imports and audit trail. | **1 campus cluster · 5 halls · 67 verified SIU rooms (130 total catalog records including archived/demo) · 536 simulated assets**, plus local SMTP testing and controlled dead-letter redrive. |

## G01 Workflow & G03 ACL Isolation

<div align="center">
  <img src="docs/media/schoolops-g01-g03-workflow.svg" alt="G01 6-step workflow with ClamAV quarantine and G03 per-case ACL isolation" width="100%" />
</div>

## Two-Repository Architecture

SchoolOps pins [Sirocco Core `v0.2.4`](https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.4) by SHA-256 digest in [`infra/core-dependency.json`](infra/core-dependency.json) instead of vendoring Core source code. Both repositories can be built, audited, backed up (AES-256-GCM pair backup), and upgraded independently.

<div align="center">
  <img src="docs/media/schoolops-architecture.svg" alt="Two-repository architecture separating SchoolOps and Sirocco Core" width="100%" />
</div>

## Quick Start

Requires **Node.js 22.16.0** (pinned in [`.nvmrc`](.nvmrc)), **pnpm 11.25.0**, **Git**, **tar**, and **Docker Compose** (Linux containers).

### From Official Release Pair

1. Download `sirocco-schoolops-0.2.4-source.tar.gz` from SchoolOps releases together with `sirocco-core-0.2.4-source.tar.gz` and `sirocco-core-0.2.4.tgz` from Core releases, then verify `SHA256SUMS`.
2. Extract SchoolOps, place the two Core files in `/path/to/core-assets`, and run:

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

3. Open `http://localhost:3001` (operational workspace) or `http://localhost:3001/admin.html` (admin portal) and sign in with demo accounts using `DEMO_PASSWORD` from `.env`.

### Developer Build & Verification

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm source:verify
```

Additional suites: `node scripts/test-accounts.mjs` (isolated PostgreSQL 17 dual-admin integration), `node apps/web/test/admin-workspace.browser.mjs` (Playwright admin UI checks), `pnpm test:e2e`, `pnpm legal:audit`, `pnpm siu:status`, `pnpm siu:up`, `pnpm siu:stop`.

## Repository Layout

```text
sirocco-schoolops/
├── apps/api/       # Express API, outbox worker, G01/G03, account-admin, unit & integration tests
├── apps/web/       # React 19 + Vite operational workspace and /admin.html portal
├── packs/          # Immutable BPMN workflow and schema packages (g01, g03)
├── data/           # SIU 67-room verified reference catalog and simulated assets
├── infra/          # APISIX config, pinned container digests, Core dependency manifest
├── scripts/        # Setup, source verification, AES-256-GCM pair backup, isolated DB tests
├── tests/e2e/      # Multi-role Playwright E2E suite (Desktop & Mobile 390x844)
└── docs/           # Architecture, OpenAPI 3.1, operations guides, verification evidence
```

## Documentation & Governance

- Architecture & Contracts: [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [ACCOUNT-ADMIN.md](docs/ACCOUNT-ADMIN.md) · [openapi.yaml](docs/openapi.yaml)
- Operations & Testing: [INSTALL.md](docs/INSTALL.md) · [USER-GUIDE.md](docs/USER-GUIDE.md) · [G01-V4.md](docs/G01-V4.md) · [BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) · [EVIDENCE.md](docs/verification/EVIDENCE.md)
- License & Community: [LICENSE (Apache-2.0)](LICENSE) · [DATA_LICENSE.md (CC BY 4.0)](DATA_LICENSE.md) · [NOTICE](NOTICE) · [REUSE.toml](REUSE.toml) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CITATION.cff](CITATION.cff)
