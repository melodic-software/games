import { spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";

const DEFAULT_LIMIT = 4;
const LEFT_FOR_THE_RUNNER = 1;

/** Never more than Node would start itself: https://nodejs.org/api/cli.html#--test-concurrency */
export function testConcurrency(
  configured: string | undefined,
  available: number = availableParallelism(),
): number {
  const value = configured?.trim();
  if (!value) {
    return Math.min(DEFAULT_LIMIT, Math.max(1, available - LEFT_FOR_THE_RUNNER));
  }
  if (!/^[1-9]\d*$/.test(value)) {
    throw new RangeError(
      `NODE_TEST_CONCURRENCY must be a positive integer, got "${configured ?? ""}"`,
    );
  }
  return Number(value);
}

const limitOfThisComputer = (): number => testConcurrency(process.env.NODE_TEST_CONCURRENCY);

function hasExplicitLimit(flags: readonly string[]): boolean {
  return flags.some(
    (flag) => flag === "--test-concurrency" || flag.startsWith("--test-concurrency="),
  );
}

export function nodeTestFlags(
  rawFlags: readonly string[],
  limit: number = limitOfThisComputer(),
): string[] {
  const normalized = rawFlags[0] === "--test" ? rawFlags.slice(1) : rawFlags;
  return hasExplicitLimit(normalized)
    ? ["--test", ...normalized]
    : ["--test", `--test-concurrency=${limit}`, ...normalized];
}

if (import.meta.main) {
  let limit: number;
  try {
    limit = limitOfThisComputer();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
  const outcome = spawnSync(process.execPath, nodeTestFlags(process.argv.slice(2), limit), {
    stdio: "inherit",
  });
  if (outcome.error) {
    process.stderr.write(`${outcome.error.message}\n`);
    process.exit(1);
  }
  process.exit(outcome.status ?? 1);
}
