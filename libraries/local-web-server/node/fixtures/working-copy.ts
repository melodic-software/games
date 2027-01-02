import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";

const ours = "@melodic-software";

function findRepository(): string {
  let folder = import.meta.dirname;
  while (!existsSync(join(folder, "package-lock.json"))) {
    folder = dirname(folder);
  }
  return folder;
}

/**
 * A copy of this repository with one tool in it and the tools that it uses, whose files a test can
 * change or delete while the tool runs. Its links lead into the copy, also where those of the original
 * are absolute, so that nothing is read from the original unseen. Starting a command gives the address
 * of the page that it opens.
 */
export function copyWithTool(cleanUp: AsyncDisposableStack, ...tools: readonly string[]) {
  const repository = findRepository();
  const copy = mkdtempSync(join(tmpdir(), "working-copy-"));
  cleanUp.defer(() => rmSync(copy, { recursive: true, force: true }));
  for (const name of [
    "package.json",
    "package-lock.json",
    "libraries",
    "tools/command-runner",
    "tools/page-audit",
    ...tools,
  ]) {
    cpSync(join(repository, name), join(copy, name), { recursive: true, verbatimSymlinks: true });
  }
  mkdirSync(join(copy, "node_modules", ours), { recursive: true });
  for (const name of readdirSync(join(repository, "node_modules"))) {
    if (name !== ours) {
      symlinkSync(join(repository, "node_modules", name), join(copy, "node_modules", name));
    }
  }
  for (const name of readdirSync(join(repository, "node_modules", ours))) {
    const link = join("node_modules", ours, name);
    const original = resolve(repository, link, "..", readlinkSync(join(repository, link)));
    symlinkSync(join(copy, relative(repository, original)), join(copy, link));
  }

  return {
    remove(...names: readonly string[]): void {
      for (const name of names) {
        rmSync(join(copy, name), { recursive: true });
      }
    },
    async start(...words: readonly string[]): Promise<string> {
      const toolbox = join(copy, "tools/command-runner/commands/toolbox.ts");
      const program = spawn(process.execPath, [toolbox, "--root", copy, ...words], {
        cwd: copy,
        env: { ...process.env, XDG_CONFIG_HOME: join(copy, "no-settings") },
        stdio: ["ignore", "ignore", "pipe"],
      });
      const ended = once(program, "exit");
      cleanUp.defer(async () => {
        program.kill();
        await ended;
      });
      const said: string[] = [];
      for await (const line of createInterface(program.stderr)) {
        const [address] = /http:\/\/[\w.:-]+\//.exec(line) ?? [];
        if (address) {
          program.stderr.resume();
          return address;
        }
        said.push(line);
      }
      throw new Error(said.join("\n"));
    },
  };
}
