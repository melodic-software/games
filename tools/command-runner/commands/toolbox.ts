import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { constants } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Program, Toolbox } from "@melodic-software/command-runtime";

import { isRecording, keptDays, recordsFolder } from "../node/call-records.ts";

const missingHereExit = 3;
const signalExitBase = 128;

const usage = () => `
After the same command, write:
  <name> --help           to see what a tool takes and answers with
  --root <folder> <name>  to use the tools of another repository
  --beside <folder>       after --root: a repository whose tools and formats count too
Settings order: tool default, repository settings.json, --game <folder>, ~/.config/toolbox/settings.json, command flags.
Exit codes: 0 done, 1 answer is no or failed, 2 wrong request, ${missingHereExit} missing on this computer.
Each call is recorded in ${recordsFolder()}, without its arguments, for ${keptDays} days. OTEL_SDK_DISABLED=true turns that off.
How to make a tool: ${fileURLToPath(import.meta.resolve("@melodic-software/command-runtime/tool.schema.json"))} and ${join(import.meta.dirname, "../node/examples")}
`;

const mcpUsage = ({
  root,
  beside,
}: ReturnType<typeof takePlaces>): string => `mcp: Offer the tools to an agent over MCP

It waits for an agent on standard input. Let the agent start it with:
  node "${import.meta.filename}" --root "${resolve(root)}"${beside ? ` --beside "${resolve(beside)}"` : ""} mcp
`;

function list({ tools, programs }: Toolbox): string {
  const rows = [
    ...[...tools.values(), ...programs.values()].map(
      ({ name, summary }) => [name, summary] as const,
    ),
    ["mcp", "Offer the tools to an agent over MCP"] as const,
  ];
  const width = Math.max(...rows.map(([name]) => name.length));
  return `${rows.map(([name, summary]) => `${name.padEnd(width)}  ${summary}\n`).join("")}${usage()}`;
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

function handOnSignals(forward: (signal: NodeJS.Signals) => void): void {
  for (const signal of handedOn) {
    process.on(signal, () => forward(signal));
  }
  process.on("SIGTSTP", () => {
    forward("SIGSTOP");
    process.kill(process.pid, "SIGSTOP");
  });
}

async function runProgram({ name, start }: Program, words: string[]): Promise<number> {
  const { detached, signalGroup } = await withPackages(import("@melodic-software/process-group"));
  const [command = "", ...args] = start;
  const child = spawn(command, [...args, ...words], { detached, stdio: "inherit" });
  if (child.pid) {
    handOnSignals((signal) => signalGroup(child.pid, signal));
    endGroupWithThisProcess(child.pid);
  }
  try {
    await once(child, "exit");
    return child.exitCode ?? signalExitBase + constants.signals[child.signalCode ?? "SIGKILL"];
  } catch (error) {
    const message = `Could not start ${name}. ${(error as Error).message}`;
    throw Object.assign(new Error(message), { exitCode: missingHereExit });
  }
}

async function withPackages<Part>(part: Promise<Part>): Promise<Part> {
  try {
    return await part;
  } catch (error) {
    if (!(error as NodeJS.ErrnoException).code?.endsWith("MODULE_NOT_FOUND")) {
      throw error;
    }
    const own = findPackageJSON(".", import.meta.url) ?? import.meta.filename;
    const home = dirname(findPackageJSON("..", pathToFileURL(own)) ?? ".");
    const message = `The packages of the toolbox are missing. Run: npm ci --prefix "${home}"`;
    throw Object.assign(new Error(message), { exitCode: missingHereExit });
  }
}

function letReaderLeave(error: NodeJS.ErrnoException): void {
  if (error.code !== "EPIPE") {
    throw error;
  }
}

const needsEveryTool = ["", "--help", "mcp"];

function takePlaces(words: string[], refuse: (message: string) => never) {
  const folderAfter = (flag: string): string | undefined => {
    if (words[0] !== flag) {
      return undefined;
    }
    words.shift();
    const folder = words.shift() ?? "";
    return existsSync(folder)
      ? folder
      : refuse(`There is no folder "${folder}". Write ${flag} <folder> before the name of a tool.`);
  };
  return { root: folderAfter("--root") ?? ".", beside: folderAfter("--beside") };
}

async function answer(words: string[]): Promise<void> {
  const { openToolbox, recordCall, refuse } = await withPackages(
    import("@melodic-software/command-runtime"),
  );
  const places = takePlaces(words, refuse);
  const [wanted = "", ...rest] = words;
  const isServing = wanted === "mcp" && rest.length === 0;
  if (!isServing) {
    process.stdout.on("error", letReaderLeave);
    process.stderr.on("error", letReaderLeave);
  }
  if (isRecording()) {
    const { startRecording } = await withPackages(import("../node/call-exporter.ts"));
    startRecording();
  }
  const toolbox = await openToolbox(places.root, {
    beside: places.beside,
    only: needsEveryTool.includes(wanted) ? undefined : wanted,
  });
  for (const problem of toolbox.problems) {
    process.stderr.write(`${problem}\n`);
  }
  const tool = toolbox.tools.get(wanted);
  const program = toolbox.programs.get(wanted);
  if (tool) {
    const { commandLine } = await import("./command-line.ts");
    const print = (text: string): void => {
      process.stdout.write(`${text}\n`);
    };
    process.exitCode = (await commandLine(rest, { toolbox, tool, print })) ? 1 : 0;
  } else if (program) {
    process.exitCode = await recordCall({
      name: program.name,
      act: () => runProgram(program, rest),
      exitCodeOf: (exitCode) => exitCode,
      runsHere: false,
    });
  } else if (isServing) {
    const { serveMcp } = await withPackages(
      import("@melodic-software/command-runtime/mcp-server.ts"),
    );
    serveMcp(toolbox);
  } else if (wanted === "mcp") {
    process.stdout.write(mcpUsage(places));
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
