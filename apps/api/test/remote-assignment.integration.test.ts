// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type pg from "pg";
import { createApp } from "@sirocco/core/app";
import { coreConnectorRouter } from "@sirocco/core/core-connector";
import { Flowable } from "@sirocco/core/workflow";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
const url = process.env.FLOWABLE_TEST_URL;
test(
  "SchoolOps remote assignment crosses authenticated Core HTTP and updates the real isolated Flowable task",
  { skip: !url },
  async () => {
    assert.equal(process.env.FLOWABLE_TEST_SCOPE, "isolated-business-check");
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    const engine = new Flowable(
      url!,
      process.env.FLOWABLE_TEST_USER!,
      process.env.FLOWABLE_TEST_PASSWORD!,
    );
    const secret = "synthetic-schoolops-connector-credential-0123456789";
    const connector = coreConnectorRouter(engine, {} as any, {} as any, secret);
    const app = createApp({
      coreOnly: true,
      connector,
      pool: {} as pg.Pool,
      workflow: engine,
      issuer: "https://test.invalid",
      audience: "test",
      key: async () => {
        throw Error("Unexpected end user auth");
      },
      technicianId: "33333333-3333-4333-8333-333333333333",
      definitionId: () => undefined,
      readiness: async () => ({}),
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const remote = new RemoteWorkflow(
        new CoreConnection(
          "http://127.0.0.1:" +
            (server.address() as AddressInfo).port +
            "/api/core/connector",
          secret,
        ),
      );
      const id = "remoteAssignmentCheck" + randomUUID().replaceAll("-", "");
      const xml =
        '<?xml version="1.0" encoding="UTF-8"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn" targetNamespace="siroccoRemoteChecks"><process id="' +
        id +
        '" isExecutable="true"><startEvent id="start"/><sequenceFlow id="a" sourceRef="start" targetRef="repair"/><userTask id="repair" name="Synthetic remote work" flowable:assignee="' +
        "$" +
        '{worker}"/><sequenceFlow id="b" sourceRef="repair" targetRef="end"/><endEvent id="end"/></process></definitions>';
      const definition = await engine.deployXml(xml, id),
        key = "remote-assignment-" + randomUUID();
      const instance = await engine.startWithVariables(definition, key, {
        worker: "old-user",
      });
      const original = (await engine.tasks(instance.id))[0]!;
      const command = {
        businessKey: key,
        processId: instance.id,
        definitionId: definition,
        taskId: original.id,
        taskKey: "repair",
        expectedAssignee: "old-user",
        assignee: "new-user",
        bindings: [
          { name: "worker", expectedValue: "old-user", value: "new-user" },
        ],
      };
      const changed = await remote.changeTaskAssignment(command);
      assert.equal(changed.id, original.id);
      assert.equal(changed.assignee, "new-user");
      assert.equal(
        (await remote.changeTaskAssignment(command)).id,
        original.id,
      );
      assert.equal(await engine.taskEnded(original.id, instance.id), false);
      await engine.complete(original.id);
      assert.equal(await engine.finished(instance.id), true);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
