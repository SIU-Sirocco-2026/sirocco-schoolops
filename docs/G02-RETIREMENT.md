# G02 retirement

SchoolOps is narrowing its operational scope to G01, G03 and the campus catalog. The implementation is in progress. Historical migrations retain their table definitions for safe upgrades; new installations no longer seed monitoring sources or monitoring accounts.

The retired G02 endpoints return HTTP 410 PACK_RETIRED. Runtime pack configuration ignores historical g02 entries, including explicitly injected settings. Installation and activation are rejected before database or engine effects. Observation routing and raw-archive worker lanes are removed. A legacy pending command is blocked with PACK_RETIRED_RECONCILIATION_REQUIRED, retaining business status and IDs; this is not a successful business completion or proof that an earlier engine effect did not occur. Cutover must reconcile such effects against the original operation IDs before exporting a final archive.

Before cutover, pause G02 writers, inventory cases/commands/episodes/observations/files, create an encrypted connected-pair backup, and export the historical graph. Preserve memberships and ACL references with the private archive. Clean evidence bytes and hydrated raw measurements are verified against their stored hashes. Unclean objects remain quarantined in the encrypted full backup and are excluded from the readable evidence archive. Keep the decryption key separately protected.

The offline archive verifier uses only Node built-ins and can be copied outside the application checkout:

~~~sh
node scripts/verify-retirement-archive.mjs --input ARCHIVE.json --expect-sha256 TRUSTED_ARCHIVE_HASH
~~~

Use the independently recorded SHA256, not a hash supplied by an untrusted archive. The verifier checks the envelope, table counts and hashes, lineage and case references, raw payload hashes, pending-command absence, and clean evidence bytes. Checksums establish integrity within this scheme; they are not legal certification or a digital signature. OS/filesystem access controls protect who may read a decrypted archive. Do not put case data, keys, tokens or private backups into a source release.

After validation, remove G02 UI, scripts and installation artifacts, then verify fresh install, legacy upgrade and restart/restore. Do not delete historical rows or referenced engine tasks merely to make menus disappear. The operational deployment must not be called retired until these remaining cutover checks pass.

## Readback during cutover

After a verified connected-pair backup, stop G02 writers and inspect outstanding commands using the compiled operator entry point inside the application environment:

~~~sh
node dist/retire-g02.js
node dist/retire-g02.js --command COMMAND_UUID
node dist/retire-g02.js --apply --command COMMAND_UUID
~~~

Inventory is the default. Apply selects one explicit retired command and requires scoped connector 2.0. It preserves the original command ID, actor and revision and sets Core reconciliation-only headers for every engine operation. An unsent effect becomes cancelled with PACK_RETIRED_BEFORE_DISPATCH. An accepted effect is read back through its original operation ID and the application projection is reconciled. A changed request body, unavailable Core or legacy connector leaves the case unresolved and returns an error; no ordinary mutation fallback is used. A repeated readback of a terminal command does nothing.

The blocking audit entry stores commandId in details so it does not consume the unique terminal event identity. A final archive is rejected while a command is pending or blocked. Preserve the original business outcome; retirement itself must not turn an unresolved incident into a successful repair.

## Runtime release gates

Migration 25 refuses startup when a G02 command is pending or blocked. After operator readback and a verified backup/export, it records a retirement snapshot, disables monitoring sources, removes the active G02 revision and removes monitoring roles while preserving other roles and historical case rows. Running it again preserves one retirement record and one retirement event.

The release pair requires seven runtime checks on a fresh install and seven on an upgraded legacy dataset. Run the same verifier with the trusted offline archive:

~~~sh
node scripts/verify-g02-retirement.mjs --isolated-demo --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
node scripts/verify-g02-retirement.mjs --isolated-demo --legacy --archive ARCHIVE.json --archive-sha256 TRUSTED_HASH
~~~

Use separate fresh and upgraded deployments with no concurrent testers; the verifier restarts API/worker and creates synthetic G01/G03 cases. It checks config, retired API paths, pack operations, runtime layout, inactive jobs, restart behavior and offline integrity. Legacy mode also compares retained case identities against the archive. Pair recovery now takes the same archive arguments and verifies retirement state after restoration, alongside exact database and object fingerprints. Historical reports for active G02 are not acceptance evidence for the retired scope.
