import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { commandLine } from "./command-line.ts";
import { refuse } from "./refuse.ts";
import { openToolbox, type Toolbox } from "./tools.ts";

const usage = `
After the same command, write:
  <name> --help           to see what a tool takes and answers with
  --root <folder> <name>  to use the tools of another repository
How to make a tool: ${join(import.meta.dirname, "README.md")}
`;

const mcpUsage = (root: string): string => `mcp: Offer the tools to an agent over MCP

It waits for an agent on standard input. Let the agent start it with:
  node "${import.meta.filename}" --root "${resolve(root)}" mcp
`;

function list({ tools }: Toolbox): string {
  const rows = [
    ...[...tools.values()].map(({ name, summary }) => [name, summary] as const),
    ["mcp", "Offer the tools to an agent over MCP"] as const,
  ];
  const width = Math.max(...rows.map(([name]) => name.length));
  return `${rows.map(([name, summary]) => `${name.padEnd(width)}  ${summary}\n`).join("")}${usage}`;
}

async function answer(words: string[]): Promise<void> {
  const [root = "", wanted = "", ...rest] =
    words[0] === "--root" ? words.slice(1) : [".", ...words];
  if (!existsSync(root)) {
    refuse(`There is no folder "${root}". Write --root <folder> before the name of a tool.`);
  }
  const toolbox = await openToolbox(root);
  for (const problem of toolbox.problems) {
    process.stderr.write(`${problem}\n`);
  }
  const tool = toolbox.tools.get(wanted);
  if (tool) {
    const print = (text: string): void => {
      process.stdout.write(`${text}\n`);
    };
    process.exitCode = (await commandLine(rest, { toolbox, tool, print })) ? 1 : 0;
  } else if (wanted === "mcp" && rest.length === 0) {
    const { serveMcp } = await import("./mcp-server.ts");
    serveMcp(toolbox);
  } else if (wanted === "mcp") {
    process.stdout.write(mcpUsage(root));
  } else if (["", "--help"].includes(wanted)) {
    process.stdout.write(list(toolbox));
  } else {
    refuse(`Nothing is called "${wanted}". Run toolbox alone for the list.`);
  }
}

try {
  await answer(process.argv.slice(2));
} catch (error) {
  const { message, exitCode = 1 } = error as Error & { exitCode?: number };
  process.stderr.write(`${message}\n`);
  process.exitCode = exitCode;
}
