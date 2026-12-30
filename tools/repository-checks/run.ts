import { type StdioOptions, spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Outcome {
  readonly status: number | null;
  readonly output: string;
  readonly errors: string;
  readonly isMissing: boolean;
  readonly isTooSlow: boolean;
}

interface Place {
  readonly cwd: string;
  readonly seconds?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly encoding?: "utf8" | "latin1";
}

export const millisecondsPerSecond = 1000;
const limiter = fileURLToPath(import.meta.resolve("./run-with-timeout.ts"));

/** Files instead of pipes: in the sandboxes of some agents, what a program says into a pipe is lost. */
function openListeners(encoding: BufferEncoding = "utf8") {
  const folder = mkdtempSync(join(tmpdir(), "run-"));
  const paths = [join(folder, "output"), join(folder, "errors")] as const;
  const [output, errors] = [openSync(paths[0], "w"), openSync(paths[1], "w")];
  return {
    reasonFile: join(folder, "reason"),
    stdio: ["ignore", output, errors] as StdioOptions,
    read(): { output: string; errors: string } {
      closeSync(output);
      closeSync(errors);
      const said = {
        output: readFileSync(paths[0], encoding),
        errors: readFileSync(paths[1], encoding),
      };
      rmSync(folder, { recursive: true, force: true });
      return said;
    },
  };
}

function prepareRun(program: string, words: string[], place: Place) {
  const { cwd, seconds, env, encoding } = place;
  const listeners = openListeners(encoding);
  const [first, all] = seconds
    ? [process.execPath, [limiter, listeners.reasonFile, String(seconds), program, ...words]]
    : [program, words];
  return { first, all, cwd, env: env ?? process.env, listeners };
}

function finalizeOutcome(
  status: number | null,
  spawnCode: string | undefined,
  listeners: ReturnType<typeof openListeners>,
): Outcome {
  const written = existsSync(listeners.reasonFile)
    ? readFileSync(listeners.reasonFile, "utf8")
    : "";
  const reason = spawnCode ?? written;
  return {
    status,
    ...listeners.read(),
    isMissing: reason === "ENOENT",
    isTooSlow: reason === "ETIMEDOUT",
  };
}

/** Every outside program starts here, with its input closed, because some sandboxes forbid opening one. */
export function run(program: string, words: string[], place: Place): Outcome {
  const { first, all, cwd, env, listeners } = prepareRun(program, words, place);
  const { status, error } = spawnSync(first, all, { cwd, env, stdio: listeners.stdio });
  const spawnCode =
    error && "code" in error && typeof error.code === "string" ? error.code : undefined;
  return finalizeOutcome(status, spawnCode, listeners);
}

/** Async sibling of `run` so independent clean-copy suites execute concurrently. */
export function runAsync(program: string, words: string[], place: Place): Promise<Outcome> {
  const { first, all, cwd, env, listeners } = prepareRun(program, words, place);
  return new Promise<Outcome>((settle) => {
    let spawnCode: string | undefined;
    const child = spawn(first, all, { cwd, env, stdio: listeners.stdio });
    child.on("error", (error: NodeJS.ErrnoException) => {
      spawnCode = error.code;
    });
    child.on("close", (status) => settle(finalizeOutcome(status, spawnCode, listeners)));
  });
}

/** Works while something else goes on. */
export function runBeside(program: string, words: string[], cwd: string) {
  const listeners = openListeners();
  const child = spawn(program, words, { cwd, stdio: listeners.stdio });
  let failure = "";
  child.on("error", (error) => {
    failure = `${error.message}\n`;
  });
  return new Promise<{ status: number | null; output: string }>((settle) => {
    child.on("close", (status) => {
      const { output, errors } = listeners.read();
      settle({ status, output: `${output}${errors}${failure}` });
    });
  });
}

/** Git answers, or nothing after it can be trusted. */
export function askGit(cwd: string, ...words: string[]): string {
  const { status, output, errors } = run("git", words, { cwd });
  if (status !== 0) {
    throw new Error(`git ${words.join(" ")} failed in ${cwd}: ${errors.trim()}`);
  }
  return output;
}

export function isOnThisComputer(program: string): boolean {
  const endings = process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  return (process.env["PATH"] ?? "")
    .split(delimiter)
    .some((folder) => endings.some((ending) => existsSync(join(folder, `${program}${ending}`))));
}

export function isHookInstalled(root: string): boolean {
  const words = ["rev-parse", "--git-path", "hooks/pre-commit"];
  const { status, output } = run("git", words, { cwd: root });
  return status === 0 && existsSync(resolve(root, output.trim()));
}
