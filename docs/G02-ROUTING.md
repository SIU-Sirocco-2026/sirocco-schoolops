> Lịch sử G02 trước retirement: giữ để truy vết phiên bản cũ. Các endpoint/lệnh bên dưới không còn hoạt động trong bản hiện hành. Xem [runbook gỡ G02](G02-RETIREMENT.md).

# G02 routing and source delivery

Migration 11 separates a detected episode from assignment. Raw observations, quality, the pinned rule revision, episode and observation links commit before routing. A pending episode has no case yet. A separate worker retries without receiving the original observation again. On a valid recipient it creates a case and its durable workflow command in one transaction using the stable episode ID. Engine execution keeps using the existing command executor.

## Operations

- GET /api/g02/routing: technical admin can inspect source configuration and pending episode counts; it does not grant sample/case read access.
- POST /api/g02/sources/{id}/routing: technical admin provides officerId and a reason of 5–1000 characters. The recipient must be enabled with environment_officer role. Change is audited; pending episodes become eligible for retry. This changes pending/future routing, not the owner of an existing case.
- GET /api/g02/episodes: current source officer can see pending episodes; routed case visibility follows existing case relations.
- GET /api/g02/sources: lastValidReceivedAt, staleAfterSeconds, freshness and pendingRouting supplement the existing fields. Invalid/late/duplicate packets do not refresh the valid-delivery clock. Default timeout is 900 seconds.

The replay UI refreshes source metadata every 15 seconds while visible, supports sources in the current officer's scope and shows pending routing without an invalid case link. A fresh replay source means recent valid delivery, not a current environmental measurement or a health conclusion.

## Checks

API integration tests require an explicitly selected loopback PostgreSQL database named schoolops_business_tests. Set both DATABASE_URL and SIROCCO_TEST_DATABASE_URL to that dedicated database, then run the API test suite. Without the explicit integration variable, the integration test is skipped; a unit-only run is not evidence of database integration. Never point these tests at the demo database.

pnpm test:g02:ui runs synthetic component checks in headless Chromium. It uses no demo credentials or mutations and writes desktop/mobile screenshots and a JSON result under test-results/g02-component. Connected engine E2E, upgrade/restore gates and human acceptance remain separate.
