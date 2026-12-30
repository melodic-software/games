import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { runCli } from "./cli.ts";
import { createGitHubWaitServer, WAIT_TOOL_NAME } from "./server.ts";
import { createFakeWaitPort, TEST_REPOSITORY, TEST_RUN_ID } from "./test-support/wait-port.ts";

function parseText(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const [content] = result.content as { readonly text?: string }[];
  return JSON.parse(content?.text ?? "{}");
}

async function callTool(input: Record<string, unknown>) {
  const { port, calls } = createFakeWaitPort({ runStatus: "completed" });
  const server = createGitHubWaitServer({ github: port });
  const client = new Client({ name: "github-wait-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const result = await client.callTool({ name: WAIT_TOOL_NAME, arguments: input });
    return { failed: Boolean(result.isError), answer: parseText(result), calls };
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}

async function callCli(argv: readonly string[]) {
  const { port, calls } = createFakeWaitPort({ runStatus: "completed" });
  let written = "";
  const write = (text: string) => {
    written += text;
  };
  const code = await runCli(argv, { github: port, io: { stdout: write, stderr: write } });
  return { failed: code !== 0, answer: JSON.parse(written), calls };
}

describe("createGitHubWaitServer", () => {
  for (const [name, repository] of [
    ["a finished run", TEST_REPOSITORY],
    ["an invalid repository", "acme/../demo-app"],
  ] as const) {
    it(`gives the same answer as the CLI for ${name}`, async () => {
      const overMcp = await callTool({ repository, kind: "run", id: TEST_RUN_ID });
      const overCli = await callCli([
        ...["--repo", repository, "--kind", "run", "--id", String(TEST_RUN_ID)],
      ]);
      delete overMcp.answer.elapsedMs;
      delete overCli.answer.elapsedMs;
      assert.deepEqual(overMcp, overCli);
    });
  }

  it("does not offer issues", async () => {
    const { failed, calls } = await callTool({
      repository: TEST_REPOSITORY,
      kind: "issue",
      id: 9,
    }).catch((error: unknown) => ({ failed: error instanceof Error, calls: [] }));
    assert.equal(failed, true);
    assert.deepEqual(calls, []);
  });

  it("starts over stdio with one read-only tool", async () => {
    const client = new Client({ name: "github-wait-startup-test", version: "0.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("./index.ts", import.meta.url))],
      }),
    );
    try {
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint]),
        [[WAIT_TOOL_NAME, true]],
      );
    } finally {
      await client.close();
    }
  });
});
