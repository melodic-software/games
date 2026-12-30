import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import manifest from "../package.json" with { type: "json" };
import type { Given, Takes, Tool, Toolbox } from "./tools.ts";

const saved = {
  type: "object",
  required: ["savedTo"],
  properties: { savedTo: { type: "string" } },
};

export const withoutShellOnlyArguments = ({ takes, shellOnlyArguments }: Tool): Takes => ({
  ...takes,
  properties: Object.fromEntries(
    Object.entries(takes.properties).filter(([name]) => !shellOnlyArguments.includes(name)),
  ),
});

export const needsShell = ({ takes, shellOnly, shellOnlyArguments }: Tool): boolean =>
  shellOnly || shellOnlyArguments.some((name) => takes.required?.includes(name));

export function serveMcp({ tools, schemaOf, call }: Toolbox): void {
  serveStdio(() => {
    const server = new McpServer({ name: "toolbox", version: manifest.version });
    for (const tool of tools.values().filter((one) => !needsShell(one))) {
      const { name, summary, writes } = tool;
      const answers = { type: "object" as const, anyOf: [schemaOf(writes), saved] };
      server.registerTool(
        name,
        {
          description: `${summary}. Answers with ${writes}.`,
          inputSchema: fromJsonSchema<Given>(withoutShellOnlyArguments(tool)),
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
