<!-- SPDX-License-Identifier: Apache-2.0 -->

<div align="center">

<img src="docs/media/sirocco-schoolops-v0.2.1-banner.png" alt="Sirocco SchoolOps v0.2.1 Banner" width="100%" />

<h3>Campus facility operations (G01), ACL-isolated safety case handling (G03), and SIU campus catalog built on Sirocco Core.</h3>

<p>
  <a href="README.md">Tiếng Việt</a> · <strong>English</strong>
</p>

<p>
  <a href="https://schoolops.salgo.io.vn"><img src="https://img.shields.io/badge/Live_Demo-schoolops.salgo.io.vn-8A1538?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-schoolops/releases/tag/v0.2.1"><img src="https://img.shields.io/badge/Release-v0.2.1-6A142D?style=flat-square" alt="Release v0.2.1" /></a>
  <a href="https://github.com/SIU-Sirocco-2026/sirocco-core/releases/tag/v0.2.2"><img src="https://img.shields.io/badge/Sirocco_Core-v0.2.2-0B556B?style=flat-square" alt="Sirocco Core v0.2.2" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-1F6FEB?style=flat-square" alt="Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Playwright_E2E-55%2F55_passed-1F883D?style=flat-square" alt="Playwright E2E 55/55" />
</p>

</div>

---

**Sirocco SchoolOps** is an open-source campus operations application developed by team **SIU Sirocco** for OLP Open-Source Software 2026 (**DX-OS Open-Core**). SchoolOps owns its React 19 UI, Express API, domain rules, and PostgreSQL database while delegating SSO identity, BPMN workflow execution, and ClamAV-quarantined file storage over HTTP to [Sirocco Core](https://github.com/SIU-Sirocco-2026/sirocco-core).

## Live Demo

- SchoolOps Web Portal: [schoolops.salgo.io.vn](https://schoolops.salgo.io.vn)
- SchoolOps Admin Portal: [schoolops.salgo.io.vn/admin.html](https://schoolops.salgo.io.vn/admin.html)
- Companion App sharing the same Core ([Eco-Track](https://github.com/SIU-Sirocco-2025/Eco-Track)): [ecotrack.salgo.io.vn](https://ecotrack.salgo.io.vn)

## Product Walkthrough

<div align="center">
  <img src="docs/media/schoolops-walkthrough.gif" alt="Walkthrough of G01, G03, and Administration views in Sirocco SchoolOps" width="96%" />
</div>

<details open>
<summary>Desktop &amp; Mobile (390×844) operational UI showcase</summary>

<div align="center">
  <img src="docs/media/sirocco-schoolops-v0.2.1-showcase.png" alt="Sirocco SchoolOps v0.2.1 Desktop and Mobile 390x844 showcase" width="100%" />
</div>

</details>

## Functional Modules

| Module | Workflow Scope | Technical Guarantees |
| --- | --- | --- |
| **G01 · Facility Operations** | Incident reporting from catalog or classroom QR (`/?view=g01&room=<id>`), triage/clarification, technician assignment, evidence upload, and 6-step acceptance. | Supports return-for-info and rework loops; blocks approval until ClamAV marks attachments clean (`VerifiedScanReceipt`); pins workflow version (`G01 v4`) per active case. |
| **G03 · Restricted Safety** | Intake and handling of sensitive safety reports with per-case ACL isolation. | Explicit per-case ACL blocks G01 users and `admin` even with a direct case ID; logs every view and file download in `access log`. |
| **Admin & SIU Catalog** | Operations dashboard, Keycloak user/role lifecycle, SLA & team routing, room/equipment CSV import. | **1 campus cluster · 5 halls · 67 verified SIU rooms (130 total catalog records including archived/demo) · 536 simulated assets**, plus SMTP delivery tracking and controlled redrive. |

## G01 Workflow & G03 ACL Isolation

<div align="center">
  <img src="docs/media/schoolops-g01-g03-workflow.svg" alt="G01 6-step workflow with ClamAV quarantine and G03 per-case ACL isolation" width="100%" />
</div>

## Two-Repository Architecture

SchoolOps pins `Sirocco Core v0.2.2` by SHA-256 digest in [`infra/core-dependency.json`](infra/core-dependency.json) rather than bundling Core source code. Both repositories can be built, audited, backed up (AES-256-GCM pair backup), and upgraded independently.

<div align="center">
  <img src="docs/media/schoolops-architecture.svg" alt="Two-repository architecture separating SchoolOps v0.2.1 and Sirocco Core v0.2.2" width="100%" />
</div>

## Build & Run From Source

Requires **Node.js 22.16.0**, **pnpm 11.25.0**, **Git**, **tar**, and **Docker Compose** (Linux containers).

1. Download `sirocco-schoolops-0.2.1-source.tar.gz` from SchoolOps releases together with `sirocco-core-0.2.2-source.tar.gz` and `sirocco-core-0.2.2.tgz` from Core releases, and verify `SHA256SUMS`.
2. Extract SchoolOps, place the two Core release files in `/path/to/core-assets`, and run:

```bash
pnpm siu:setup --assets-dir /path/to/core-assets
```

3. Open `http://localhost:3001` and sign in with `reporter` and `DEMO_PASSWORD` from `.env`.

Operational scripts: `pnpm siu:status`, `pnpm siu:up`, `pnpm siu:stop`, `pnpm source:verify`, `pnpm legal:audit`, `pnpm test:e2e`.

## Verification & Governance

- Automated CI (`SchoolOps checks`): 55/55 Playwright E2E tests (Desktop & Mobile `390x844`), 59 script/unit tests, `pnpm source:verify` (local links, OpenAPI 3.1 route coverage, SPDX headers, image pins), `pnpm legal:audit` (CycloneDX SBOM + third-party notices), and `pnpm release:prepare`.
- Documentation: [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [CONNECTED-CORE.md](docs/CONNECTED-CORE.md) · [INSTALL.md](docs/INSTALL.md) · [USER-GUIDE.md](docs/USER-GUIDE.md) · [G01-V4.md](docs/G01-V4.md) · [BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) · [EVIDENCE.md](docs/verification/EVIDENCE.md) · [openapi.yaml](docs/openapi.yaml)
- License & Community: [LICENSE (Apache-2.0)](LICENSE) · [NOTICE](NOTICE) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CITATION.cff](CITATION.cff)
