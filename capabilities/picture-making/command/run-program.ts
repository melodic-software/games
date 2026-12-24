import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";

import { MissingHere, type Order, OutOfUsage } from "./maker.ts";

interface Said {
  readonly stdout: string;
  readonly stderr: string;
}

const withoutApiKeys = (): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.endsWith("_API_KEY")));

/** Runs the program of a maker in the folder of its order, and stops it with the order. */
export async function runProgram(
  program: string,
  args: readonly string[],
  { workFolder, signal }: Pick<Order, "workFolder" | "signal">,
): Promise<Said> {
  signal.throwIfAborted();
  const child = spawn(program, args, {
    cwd: workFolder,
    env: withoutApiKeys(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stop = (): void => {
    child.kill();
    child.stdout.destroy();
    child.stderr.destroy();
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    const [stdout, stderr] = await Promise.all([
      text(child.stdout),
      text(child.stderr),
      once(child, "close"),
    ]);
    return { stdout, stderr };
  } catch (error) {
    signal.throwIfAborted();
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new MissingHere(`${program} is not installed here.`);
    }
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

const usageWords =
  /usage limit|out of (usage|quota|credits)|quota (exceeded|reached)|rate limit|RESOURCE_EXHAUSTED|\b429\b/i;
const mostLetters = 600;

/** Every program words it differently, so this reads what it said. */
export function refuseWith(words: string): never {
  const message = `It made no picture, and said: ${words.trim().slice(-mostLetters) || "nothing"}`;
  throw usageWords.test(words) ? new OutOfUsage(message) : new Error(message);
}
