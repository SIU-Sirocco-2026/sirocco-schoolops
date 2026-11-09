// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { connectorContract } from "@sirocco/core/connector-contract";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
test("RemoteWorkflow sends assignment through the guarded connector instead of generic task completion", async () => {
  const token = "synthetic-server-credential-0123456789";
  const seen: any[] = [];
  const server = createServer(async (req, res) => {
    if (req.url?.endsWith("/contract")) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(connectorContract()));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    seen.push({
      method: req.method,
      path: req.url,
      authorization: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString()),
    });
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        task: {
          id: "task",
          assignee: "new",
          processInstanceId: "process",
          taskDefinitionKey: "repair",
          name: "Work",
        },
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const connection = new CoreConnection(
      "http://127.0.0.1:" +
        (server.address() as AddressInfo).port +
        "/api/core/connector",
      token,
    );
    const workflow = new RemoteWorkflow(connection);
    const input = {
      businessKey: "case",
      processId: "process",
      definitionId: "definition",
      taskId: "task",
      taskKey: "repair",
      expectedAssignee: "old",
      assignee: "new",
      bindings: [{ name: "worker", expectedValue: "old", value: "new" }],
    };
    const task = await workflow.changeTaskAssignment(input);
    assert.equal(task.assignee, "new");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].method, "POST");
    assert.equal(seen[0].path, "/api/core/connector/workflow/assignment");
    assert.equal(seen[0].authorization, "Bearer " + token);
    assert.deepEqual(seen[0].body, input);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
