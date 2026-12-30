import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { parseConfig, type SqlServerConfig } from "../core/config.ts";
import { type CreateSqlServerOptions, createSqlServer } from "./server.ts";

const EXPECTED_TOOLS = [
  "describe_environments",
  "list_databases",
  "list_objects",
  "describe_object",
  "query",
  "preview_write",
  "write",
];

function makeConfig(localWrite = false): SqlServerConfig {
  return parseConfig({
    schemaVersion: 1,
    environments: {
      dev: {
        server: localWrite ? "127.0.0.1" : "db.example.test",
        local: localWrite,
        databases: ["app"],
        expect: { serverName: "srv-dev", engineEdition: 3 },
        auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
        write: {
          mode: "approve",
          maxRows: 5,
          auth: { type: "sql-login", user: { env: "RW_U" }, password: { env: "RW_P" } },
        },
      },
    },
  });
}

async function connectClient(options: CreateSqlServerOptions) {
  const instance = createSqlServer({
    resolveAuth: async () => ({ type: "default", options: { userName: "u", password: "p" } }),
    ...options,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    async close() {
      await client.close();
      await instance.close();
    },
  };
}

describe("MCP server contract, annotations, and skills", () => {
  it("exposes identical 7-tool surface with listChanged: false across valid/invalid configs and excludes setup skill", async () => {
    const valid = await connectClient({ config: makeConfig(), writeEnabled: true });
    const invalid = await connectClient({ configError: "broken config file" });
    const localNoApproval = await connectClient({
      config: makeConfig(true),
      writeEnabled: true,
      approvalOptOut: true,
    });
    try {
      assert.equal(valid.client.getServerCapabilities()?.tools?.listChanged, false);
      const { tools: validTools } = await valid.client.listTools();
      const { tools: invalidTools } = await invalid.client.listTools();
      const { tools: localTools } = await localNoApproval.client.listTools();

      assert.deepEqual(
        validTools.map((t) => t.name),
        EXPECTED_TOOLS,
      );
      assert.deepEqual(
        invalidTools.map((t) => t.name),
        EXPECTED_TOOLS,
      );

      for (const tool of validTools) {
        if (tool.name === "write") {
          assert.equal(tool.annotations?.destructiveHint, true);
          assert.equal(tool.annotations?.readOnlyHint, undefined);
          assert.equal(tool.annotations?.idempotentHint, undefined);
          assert.equal(tool._meta?.["anthropic/requiresUserInteraction"], true);
        } else {
          assert.equal(tool.annotations?.readOnlyHint, true);
          assert.equal(tool.annotations?.destructiveHint, undefined);
        }
        if (["list_objects", "describe_object", "query"].includes(tool.name)) {
          assert.equal(tool._meta?.["anthropic/maxResultSizeChars"], 50_000);
        }
      }
      assert.equal(
        localTools.find((t) => t.name === "write")?._meta?.["anthropic/requiresUserInteraction"],
        undefined,
      );

      const badCall = await invalid.client.callTool({
        name: "describe_environments",
        arguments: {},
      });
      assert.equal(badCall.isError, true);
      assert.equal(
        (badCall.structuredContent as Record<string, unknown>)?.["code"],
        "config-invalid",
      );

      const { resources } = await valid.client.listResources();
      assert.ok(resources.length >= 3);
      assert.equal(
        resources.some((r) => r.uri.startsWith("skill://setup/")),
        false,
      );

      const skillsResult = await valid.client.request(
        { method: "skills/list", params: {} },
        z.object({ skills: z.array(z.object({ uri: z.string() })) }),
      );
      assert.equal(
        skillsResult.skills.some((s) => s.uri.includes("setup")),
        false,
      );
    } finally {
      await valid.close();
      await invalid.close();
      await localNoApproval.close();
    }
  });
});
