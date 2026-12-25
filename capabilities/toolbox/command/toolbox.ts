import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { constants } from "node:os";
import { join, resolve } from "node:path";

import { commandLine } from "./command-line.ts";
import { refuse } from "./refuse.ts";
import { openToolbox, type Program, type Toolbox } from "./tools.ts";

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

function list({ tools, programs }: Toolbox): string {
  const rows = [
    ...[...tools.values(), ...programs.values()].map(
      ({ name, summary }) => [name, summary] as const,
    ),
    ["mcp", "Offer the tools to an agent over MCP"] as const,
  ];
  const width = Math.max(...rows.map(([name]) => name.length));
  return `${rows.map(([name, summary]) => `${name.padEnd(width)}  ${summary}\n`).join("")}${usage}`;
}

const endGroupOnceInputCloses =
  'read -r _; kill -s TERM -- "-$1" && sleep 3 && kill -s KILL -- "-$1"';

const handedOn = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGWINCH", "SIGCONT"] as const;

function endGroupWithThisProcess(group: number): void {
  const watcher = spawn("sh", ["-c", endGroupOnceInputCloses, "sh", String(group)], {
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
  }).on("error", () => undefined);
  watcher.unref();
}

function tellGroupIfReachable(group: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-group, signal);
  } catch {
    return;
  }
}

function handOnSignals(group: number): void {
  for (const signal of handedOn) {
    process.on(signal, () => tellGroupIfReachable(group, signal));
  }
  process.on("SIGTSTP", () => {
    tellGroupIfReachable(group, "SIGSTOP");
    process.kill(process.pid, "SIGSTOP");
  });
}

async function runProgram({ name, start }: Program, words: string[]): Promise<number> {
  const [command = "", ...args] = start;
  const child = spawn(command, [...args, ...words], {
    detached: process.platform !== "win32",
    stdio: "inherit",
  });
  if (child.pid) {
    handOnSignals(child.pid);
    endGroupWithThisProcess(child.pid);
  }
  try {
    await once(child, "exit");
    return child.exitCode ?? 128 + constants.signals[child.signalCode ?? "SIGKILL"];
  } catch (error) {
    const message = `Could not start ${name}. ${(error as Error).message}`;
    throw Object.assign(new Error(message), { exitCode: 3 });
  }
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
  const program = toolbox.programs.get(wanted);
  if (tool) {
    const print = (text: string): void => {
      process.stdout.write(`${text}\n`);
    };
    process.exitCode = (await commandLine(rest, { toolbox, tool, print })) ? 1 : 0;
  } else if (program) {
    process.exitCode = await runProgram(program, rest);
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
