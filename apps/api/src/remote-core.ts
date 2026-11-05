// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { readFile } from "node:fs/promises";
import { Flowable, type TaskAssignment, type EngineTask } from "./workflow.js";
import type { VirusScanner } from "./scanner.js";
import type { EvidenceStore } from "./storage.js";

export class CoreConnection {
  constructor(
    private base: string,
    private token: string,
  ) {
    const url = new URL(base);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/api/core/connector" ||
      token.length < 32
    )
      throw new Error("Invalid Core connector configuration");
  }
  async request(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    binary = false,
  ) {
    const response = await fetch(this.base + path, {
      method: body === undefined ? "GET" : "POST",
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body === undefined
          ? {}
          : {
              "Content-Type": Buffer.isBuffer(body)
                ? "application/octet-stream"
                : "application/json",
            }),
        ...headers,
      },
      body:
        body === undefined
          ? undefined
          : Buffer.isBuffer(body)
            ? new Uint8Array(body).buffer
            : JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) throw new Error(`Core connector HTTP ${response.status}`);
    return binary ? Buffer.from(await response.arrayBuffer()) : response.json();
  }
}

export class RemoteWorkflow extends Flowable {
  constructor(private core: CoreConnection) {
    super("", "", "");
  }
  override async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (init.body instanceof FormData)
      throw new Error("Use deployXml for workflow deployment");
    const result = await this.core.request("/workflow", {
      path,
      method: init.method || "GET",
      ...(init.body ? { body: JSON.parse(String(init.body)) } : {}),
    });
    return (result.data === null ? undefined : result.data) as T;
  }
  override async changeTaskAssignment(
    input: TaskAssignment,
  ): Promise<EngineTask> {
    const result = await this.core.request("/workflow/assignment", input);
    return result.task as EngineTask;
  }
  override async deployXml(
    xml: string | (() => Promise<string>),
    name: string,
  ) {
    const result = await this.core.request("/deployments", {
      xml: typeof xml === "string" ? xml : await xml(),
      name,
    });
    return result.id as string;
  }
  override async deploy(path: string, name = "sirocco-foundation-v1-0-0") {
    return this.deployXml(() => readFile(path, "utf8"), name);
  }
}

export class RemoteObjectStore implements EvidenceStore {
  constructor(private core: CoreConnection) {}
  async ready() {
    await this.core.request("/ready");
  }
  async put(key: string, data: Buffer) {
    await this.core.request("/objects", data, { "X-Core-Object": key });
  }
  async get(key: string, clean = false): Promise<Buffer> {
    return this.core.request(
      "/objects",
      undefined,
      {
        "X-Core-Object": key,
        "X-Core-Clean": String(clean),
      },
      true,
    );
  }
  async promote(key: string, data: Buffer) {
    await this.core.request("/objects/promote", data, { "X-Core-Object": key });
  }
}

export class RemoteScanner implements VirusScanner {
  constructor(private core: CoreConnection) {}
  async scan(data: Buffer) {
    return this.core.request("/scan", data);
  }
  async version() {
    return (await this.core.request("/scan/version")).version as string;
  }
}
