import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

import {
  checkFrontmatterKeyOrder,
  checkSkillByteBudget,
  findDefaultNumbers,
  findUnknownTools,
} from "./hygiene.ts";

const DEFAULT_SKILL_BYTE_BUDGET = 2_048;
const DESCRIBED_DEFAULT = /\bdefault:\s*(\d+)\b/i;

export interface ConnectableSkillServer {
  connect(transport: Transport): Promise<void>;
  close(): Promise<void>;
}

export interface TestServedSkillOptions {
  readonly server: ConnectableSkillServer;
  readonly name: string;
  readonly timeoutDefaults?: readonly number[];
  readonly hasNumericDefaults?: boolean;
  readonly maxBytes?: number;
}

interface ListedTool {
  readonly name: string;
  readonly inputSchema: {
    readonly properties?: Record<string, unknown> | undefined;
  };
}

async function readServedSkill(
  server: ConnectableSkillServer,
  name: string,
): Promise<{ readonly tools: readonly ListedTool[]; readonly text: string }> {
  const client = new Client({ name: "skill-hygiene", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const { tools } = await client.listTools();
    const { contents } = await client.readResource({ uri: `skill://${name}/SKILL.md` });
    const [resource] = contents;
    const text = resource !== undefined && "text" in resource ? resource.text : undefined;
    assert.equal(typeof text, "string");
    if (typeof text !== "string") {
      throw new Error(`Expected text resource for skill://${name}/SKILL.md`);
    }
    return { tools, text };
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}

function numericDefaults({ inputSchema }: ListedTool): number[] {
  return Object.values(inputSchema.properties ?? {}).flatMap((field) => {
    if (typeof field !== "object" || field === null) {
      return [];
    }
    const schema = field as { readonly default?: unknown; readonly description?: unknown };
    if (typeof schema.default === "number") {
      return [schema.default];
    }
    const description = typeof schema.description === "string" ? schema.description : "";
    const match = DESCRIBED_DEFAULT.exec(description);
    return match ? [Number(match[1])] : [];
  });
}

export async function testServedSkill({
  server,
  name,
  timeoutDefaults = [],
  hasNumericDefaults = true,
  maxBytes = DEFAULT_SKILL_BYTE_BUDGET,
}: TestServedSkillOptions): Promise<string> {
  const { text, tools } = await readServedSkill(server, name);
  const toolNames = tools.map((tool) => tool.name);
  const fields = tools.flatMap(({ inputSchema }) => Object.keys(inputSchema.properties ?? {}));

  describe(name, () => {
    it("serves the standard frontmatter in order", () => {
      const parsed = checkFrontmatterKeyOrder(text);
      assert.ok("ok" in parsed, "refused" in parsed ? parsed.refused.rule : undefined);
      assert.equal(parsed.fields.name, name);
    });

    it("names only registered tools", () => {
      assert.ok(toolNames.some((tool) => text.includes(`\`${tool}\``)));
      assert.deepEqual(findUnknownTools(text, toolNames, fields), []);
    });

    it("leaves numeric defaults to the server", () => {
      const numbers = tools.flatMap(numericDefaults);
      assert.equal(numbers.length > 0, hasNumericDefaults, "numeric defaults in tools/list");
      assert.deepEqual(findDefaultNumbers(text, numbers, { includeSeconds: false }), []);
      assert.deepEqual(findDefaultNumbers(text, timeoutDefaults), []);
    });

    it("stays within the skill byte budget", () => {
      const { bytes, maxBytes: budget, ok } = checkSkillByteBudget(text, maxBytes);
      assert.ok(ok, `${bytes} bytes exceeds the ${budget}-byte budget`);
    });
  });
  return text;
}
