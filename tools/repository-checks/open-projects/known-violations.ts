import type { Report } from "../report.ts";
import { type CodeFiles, readJson } from "../repository.ts";
import { askGit, run } from "../run.ts";

export const list = "tools/repository-checks/open-projects/known-violations.json";
const checks = ["unnamedNumbers", "copiedFacts", "copiedLines"];
type Check = (typeof checks)[number];
type Counts = Partial<Record<Check, number>>;
type Known = Record<string, Counts>;

interface Finding {
  readonly path: string;
  readonly line: number;
  readonly what: string;
  readonly amount?: number;
}

export interface Search {
  readonly check: Check;
  readonly found: Finding[];
  readonly fix: string;
}

function before(root: string, report: Report): Known | undefined {
  const { status, output } = run("git", ["merge-base", "HEAD", "origin/main"], { cwd: root });
  if (status !== 0 && askGit(root, "remote").trim() !== "") {
    report.refuse(
      list,
      "can't be compared with main, because this clone lacks its history",
      "Fetch it: git fetch --unshallow origin && git fetch origin main:refs/remotes/origin/main. In a workflow, give the checkout fetch-depth: 0",
    );
    return undefined;
  }
  const commits = status === 0 ? [output.trim(), "HEAD"] : ["HEAD"];
  for (const commit of commits) {
    const version = `${commit}:${list}`;
    if (run("git", ["cat-file", "-e", version], { cwd: root }).status === 0) {
      return JSON.parse(askGit(root, "show", version));
    }
  }
  return undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const total = (known: Known, check: Check): number =>
  Object.values(known).reduce((sum, counts) => sum + (counts[check] ?? 0), 0);

// Why: a moved file takes its count along, so a new path may have one while the total does not rise.
function refuseIncrease(old: Known, now: Known, report: Report): void {
  for (const check of checks) {
    const rises = total(now, check) > total(old, check);
    for (const [path, counts] of Object.entries(now)) {
      const amount = counts[check] ?? 0;
      const known = old[path]?.[check];
      if (amount > (known ?? (rises ? 0 : amount))) {
        report.refuse(
          list,
          `raises ${check} for ${path}`,
          "The list may only shrink. Undo the increase and correct the code",
        );
      }
    }
  }
}

function readKnown({ root, files }: CodeFiles, report: Report): Known {
  if (!files.includes(list)) {
    return {};
  }
  const known: unknown = readJson(root, list);
  if (!isRecord(known)) {
    report.refuse(list, "needs a list of files", "Give each file its counts");
    return {};
  }
  const old = before(root, report);
  const valid: Known = Object.create(null);
  for (const [path, counts] of Object.entries(known)) {
    if (!isRecord(counts) || !Object.keys(counts).length) {
      report.refuse(list, `has no counts for ${path}`, "Remove the empty entry");
      continue;
    }
    for (const [name, amount] of Object.entries(counts)) {
      const check = checks.find((one) => one === name);
      if (!check || typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) {
        report.refuse(
          list,
          `has a bad count for ${path} (${name})`,
          "Keep only positive whole counts for known checks",
        );
      } else {
        valid[path] ??= {};
        valid[path][check] = amount;
      }
    }
  }
  if (old) {
    refuseIncrease(old, valid, report);
  }
  return valid;
}

const lists = new WeakMap<CodeFiles, Known>();

const count = (places: Finding[]) => places.reduce((sum, place) => sum + (place.amount ?? 1), 0);

export function countsOf(searches: Search[]): Known {
  const known = new Map<string, Counts>();
  for (const { check, found } of searches) {
    for (const [path, places] of Map.groupBy(found, (place) => place.path)) {
      known.set(path, { ...known.get(path), [check]: count(places) });
    }
  }
  return Object.fromEntries([...known].sort(([one], [other]) => one.localeCompare(other)));
}

type Problem = Parameters<Report["refuse"]>;

interface Compared {
  readonly places: Finding[];
  readonly amount: number;
  readonly allowed: number;
}

function describeMore(
  path: string,
  { places, amount, allowed }: Compared,
  search: Search,
): Problem[] {
  if (!allowed) {
    return places.map(({ line, what }) => [`${path}:${line}`, what, search.fix]);
  }
  const details = places.map(({ line, what }) => `    line ${line} ${what}`).join("\n");
  const excess = `exceeds ${search.check} by ${amount - allowed} (${amount} here, ${allowed} known)`;
  return [[path, `${excess}\n${details}`, search.fix]];
}

function describeFewer(path: string, { amount, allowed }: Compared, { check }: Search): Problem[] {
  const next = amount ? `Lower ${check} to ${amount}` : `Remove ${check}`;
  const left = `${path} has ${amount} of ${allowed} left for ${check}`;
  return [[list, left, `${next} and remove empty entries`]];
}

export function refuseNew(repository: CodeFiles, report: Report, search: Search): void {
  const known = lists.get(repository) ?? readKnown(repository, report);
  lists.set(repository, known);
  const grouped = Map.groupBy(search.found, ({ path }) => path);
  for (const path of new Set([...grouped.keys(), ...Object.keys(known)])) {
    const places = grouped.get(path) ?? [];
    const compared = { places, amount: count(places), allowed: known[path]?.[search.check] ?? 0 };
    if (compared.amount === compared.allowed) {
      continue;
    }
    const describe = compared.amount > compared.allowed ? describeMore : describeFewer;
    for (const problem of describe(path, compared, search)) {
      report.refuse(...problem);
    }
  }
}
