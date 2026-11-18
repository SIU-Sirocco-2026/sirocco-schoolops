// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import YAML from "yaml";
import { root, run, sourceRevision } from "./ops-lib.mjs";
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const candidates = [
  ...new Set(
    run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
      .split("\0")
      .filter(Boolean),
  ),
];
const files = [];
for (const name of candidates) {
  try {
    await stat(join(root, name));
    files.push(name);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

let checkedSourceLicenses = 0;
for (const name of files.filter((f) => /\.(ts|tsx|mjs|ps1)$/.test(f))) {
  const text = await readFile(join(root, name), "utf8");
  assert.ok(
    text
      .split(/\r?\n/)
      .slice(0, 3)
      .some((line) =>
        /^(?:\/\/|#) SPDX-License-Identifier: Apache-2\.0$/.test(line),
      ),
    `Missing source license notice: ${name}`,
  );
  checkedSourceLicenses++;
}
for (const name of files)
  assert.ok(
    !/(^|\/)(node_modules|\.env|generated|test-results|playwright-report|\.local)(\/|$)/.test(
      name,
    ),
    `Private/generated file tracked: ${name}`,
  );
for (const name of files.filter((f) =>
  /\.(md|mjs|[cm]?ts|tsx|ya?ml)$/.test(f),
)) {
  const text = await readFile(join(root, name), "utf8");
  assert.ok(
    !/[A-Z]:[\\/]Users[\\/][^\s/\\]+/i.test(text),
    `Personal Windows profile path in published source: ${name}`,
  );
}
assert.equal((await readFile(join(root, ".nvmrc"), "utf8")).trim(), "22.16.0");
for (const path of ["apps/api/package.json", "apps/web/package.json"]) {
  const p = JSON.parse(await readFile(join(root, path), "utf8"));
  assert.equal(p.version, pkg.version);
  assert.equal(p.license, "Apache-2.0");
}
assert.equal(pkg.license, "Apache-2.0");
assert.match(await readFile(join(root, "LICENSE"), "utf8"), /Apache License/);
let checkedLinks = 0;
for (const name of files.filter((f) => f.endsWith(".md"))) {
  const text = await readFile(join(root, name), "utf8");
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = match[1].split(/\s+"/)[0].replace(/^<|>$/g, "").split("#")[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    target = decodeURIComponent(target);
    await stat(resolve(root, dirname(name), target)).catch(() => {
      throw new Error(`Broken documentation link: ${name} -> ${target}`);
    });
    checkedLinks++;
  }
}
const spec = YAML.parse(
  await readFile(join(root, "docs/openapi.yaml"), "utf8"),
);
assert.equal(spec.openapi, "3.1.0");
assert.equal(spec.info.version, pkg.version);
function checkRefs(v) {
  if (!v || typeof v !== "object") return;
  if (v.$ref) {
    assert.ok(v.$ref.startsWith("#/"));
    let p = spec;
    for (const part of v.$ref.slice(2).split("/"))
      p = p?.[part.replaceAll("~1", "/").replaceAll("~0", "~")];
    assert.ok(p, `Missing OpenAPI ref ${v.$ref}`);
  }
  for (const value of Object.values(v)) checkRefs(value);
}
checkRefs(spec);
// A pinned pack must never advertise a response action absent from its public schema.
const documentedActions = new Set(
  spec.components.schemas.Case.properties.actions.items.enum,
);
for (const name of files.filter((name) =>
  /^packs\/.*\/manifest\.json$/.test(name),
)) {
  const manifest = JSON.parse(await readFile(join(root, name), "utf8"));
  for (const task of Object.values(manifest.tasks))
    for (const action of task.actions)
      assert.ok(
        documentedActions.has(action),
        "Missing OpenAPI case action " + action + " from " + name,
      );
}
let checkedOperations = 0;
async function verifyRoutes(file, prefixes, { skip = [] } = {}) {
  const text = await readFile(join(root, file), "utf8");
  for (const [, method, route] of text.matchAll(
    /(?:router|app|business)\.(get|post|put|delete|patch)\(\s*["']([^"']+)["']/g,
  ))
    for (const prefix of prefixes) {
      if (skip.includes(`${method} ${route}`)) continue;
      const path = (prefix + (route === "/" ? "" : route)).replace(
        /:([A-Za-z]+)/g,
        "{$1}",
      );
      assert.ok(
        spec.paths[path]?.[method],
        `Missing OpenAPI operation ${method} ${path} from ${file}`,
      );
      checkedOperations++;
    }
}
// Core owns its routes and OpenAPI. This check covers application-owned routes.
await verifyRoutes("apps/api/src/cases.ts", ["/api/g01"]);
await verifyRoutes("apps/api/src/cases.ts", ["/api/g03"], {
  skip: ["get /response-reminders", "get /sla-reminders"],
});
// These routers are mounted only for the packs listed here.
await verifyRoutes("apps/api/src/facility-impact.ts", ["/api/g01"]);
await verifyRoutes("apps/api/src/facility-analytics.ts", ["/api/g01"]);
await verifyRoutes("apps/api/src/case-export.ts", ["/api/g01"]);
await verifyRoutes("apps/api/src/facility-catalog.ts", [
  "/api/g01/catalog/import",
]);
await verifyRoutes("apps/api/src/facility-routing.ts", ["/api/g01/routing"]);
await verifyRoutes("apps/api/src/evidence.ts", ["/api/g01", "/api/g03"]);
await verifyRoutes("apps/api/src/packs.ts", ["/api/packs"]);
await verifyRoutes("apps/api/src/safety.ts", ["/api/g03"]);
await verifyRoutes("apps/api/src/campus.ts", ["/api/campus"]);
await verifyRoutes("apps/api/src/operations.ts", ["/api/operations"]);
await verifyRoutes("apps/api/src/asset-maintenance.ts", ["/api/campus/assets"]);
await verifyRoutes("apps/api/src/foundation-files.ts", ["/api/foundation"]);
await verifyRoutes("apps/api/src/schoolops.ts", ["/api"]);
await verifyRoutes(
  "apps/api/src/notification-http.ts",
  ["/api/g01/notifications"],
  {
    skip: ["get /dead-letter", "get /stats", "post /:id/redrive"],
  },
);
await verifyRoutes(
  "apps/api/src/notification-http.ts",
  ["/api/notification-operations"],
  {
    skip: ["get /", "get /:id", "post /:id/read"],
  },
);
for (const [path, item] of Object.entries(spec.paths))
  for (const [method, operation] of Object.entries(item))
    if (["get", "post", "put", "patch", "delete"].includes(method)) {
      const parameters = [
        ...(item.parameters || []),
        ...(operation.parameters || []),
      ];
      for (const [, name] of path.matchAll(/\{([^}]+)\}/g))
        assert.ok(
          parameters.some(
            (p) => p.in === "path" && p.name === name && p.required === true,
          ),
          `Undeclared path parameter ${method} ${path}: ${name}`,
        );
      assert.ok(operation.responses, `Missing responses: ${method} ${path}`);
    }
const lock = JSON.parse(
  await readFile(join(root, "infra/images.lock.json"), "utf8"),
);
for (const file of ["compose.yaml", "compose.smtp-local.yaml"]) {
  const compose = YAML.parse(await readFile(join(root, file), "utf8"));
  for (const service of Object.values(compose.services))
    if (service.image)
      assert.ok(
        Object.values(lock.images).includes(service.image),
        `Unpinned service image: ${service.image}`,
      );
}
for (const file of ["apps/api/Dockerfile", "apps/web/Dockerfile"])
  for (const [, image] of (await readFile(join(root, file), "utf8")).matchAll(
    /^FROM (\S+)/gm,
  ))
    assert.ok(
      Object.values(lock.images).includes(image),
      `Unpinned base image: ${image}`,
    );
await mkdir(join(root, "test-results"), { recursive: true });
await writeFile(
  join(root, "test-results/source-audit.json"),
  JSON.stringify(
    {
      sourceSha: sourceRevision(),
      sourceDirty: Boolean(run("git", ["status", "--porcelain"]).trim()),
      version: pkg.version,
      checkedLinks,
      checkedOperations,
      checkedSourceLicenses,
      privateFilesTracked: false,
      imageDigestsPinned: true,
      openApiValid: true,
    },
    null,
    2,
  ),
);
console.log(
  `Source audit passed: ${checkedLinks} local links, ${checkedOperations} implemented HTTP operations, version/license/image pins.`,
);
