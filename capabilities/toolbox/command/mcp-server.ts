import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import manifest from "./package.json" with { type: "json" };
import type { Given, Toolbox } from "./tools.ts";

const saved = {
  type: "object",
  required: ["savedTo"],
  properties: { savedTo: { type: "string" } },
};

export function serveMcp({ tools, schemaOf, call }: Toolbox): void {
  serveStdio(() => {
    const server = new McpServer({ name: "toolbox", version: manifest.version });
    for (const { name, summary, writes, takes } of tools.values()) {
      const answers = { type: "object" as const, anyOf: [schemaOf(writes), saved] };
      server.registerTool(
        name,
        {
          description: `${summary}. Answers with ${writes}.`,
          inputSchema: fromJsonSchema<Given>(takes),
          outputSchema: fromJsonSchema<Given>(answers),
        },
        async (given) => {
          try {
            const answer = await call(name, given);
            return {
              content: [{ type: "text", text: JSON.stringify(answer) }],
              structuredContent: { ...answer },
            };
          } catch (error) {
            return { isError: true, content: [{ type: "text", text: (error as Error).message }] };
          }
        },
      );
    }
    return server;
  });
}
