import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { TEST_REPOSITORY } from "./test-support/config.ts";
import type { StartReport, StartRequest } from "./test-support/counted-start.ts";

const SESSION = fileURLToPath(new URL("./test-support/counted-start.ts", import.meta.url));
const ALLOWED_REPOSITORIES = 17;
const BUDGET_AND_DISPATCH_CALLS = 2;
const UNCACHED_CALLS = ALLOWED_REPOSITORIES + BUDGET_AND_DISPATCH_CALLS;
const MAX_REPEATED_CALLS = 6;

describe("GitHub calls that count against the limit", () => {
  let cacheHome = "";

  beforeEach(async () => {
    cacheHome = await mkdtemp(join(tmpdir(), "cloud-agent-calls-"));
  });

  afterEach(() => rm(cacheHome, { recursive: true }));

  async function startInSessions(
    sessions: number,
    {
      activeRuns = {},
      cache = cacheHome,
    }: Partial<StartRequest> & { readonly cache?: string } = {},
  ): Promise<readonly StartReport[]> {
    const children = Array.from({ length: sessions }, () =>
      fork(SESSION, { env: { ...process.env, XDG_CACHE_HOME: cache } }),
    );
    await Promise.all(children.map((child) => once(child, "message")));
    return Promise.all(
      children.map(async (child) => {
        const answer = once(child, "message");
        const exit = once(child, "exit");
        child.send({ activeRuns });
        const [report] = await answer;
        await exit;
        return report as StartReport;
      }),
    );
  }

  async function startInSession(options?: Parameters<typeof startInSessions>[1]) {
    const [report] = await startInSessions(1, options);
    assert.ok(report);
    return report;
  }

  async function listCacheFiles(): Promise<readonly string[]> {
    const entries = await readdir(cacheHome, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  }

  it("spends at most 6 calls on a start in another session when nothing changed", async (t) => {
    const first = await startInSession();
    const second = await startInSession();
    t.diagnostic(
      `counted calls: first start ${first.countedCalls.length}, second start ${second.countedCalls.length}`,
    );
    assert.deepEqual([first.outcome, second.outcome], ["STARTED", "STARTED"]);
    assert.equal(first.countedCalls.length, UNCACHED_CALLS);
    assert.ok(second.countedCalls.length <= MAX_REPEATED_CALLS);
  });

  it("sees runs that became active after the last start", async () => {
    await startInSession();
    const { outcome } = await startInSession({ activeRuns: { "acme/app-0": 4, "acme/app-1": 2 } });
    assert.match(outcome, /^6 of 6 runs are active across allowlisted repositories\./);
  });

  it("does not read the other repositories when the limit of the repository refuses", async () => {
    const { outcome, countedCalls } = await startInSession({
      activeRuns: { [TEST_REPOSITORY]: 2, "acme/app-0": 4 },
    });
    assert.match(outcome, /^2 of 2 runs are active on this repository\.[^.]*\.$/);
    assert.deepEqual(
      countedCalls.filter((endpoint) => !endpoint.includes(TEST_REPOSITORY)),
      ["/user"],
    );
  });

  it("leaves a valid cache when two sessions start at the same time", async () => {
    const reports = await startInSessions(2);
    assert.deepEqual(
      reports.map(({ outcome }) => outcome),
      ["STARTED", "STARTED"],
    );
    const files = await listCacheFiles();
    assert.equal(files.length, ALLOWED_REPOSITORIES);
    for (const file of files) {
      assert.equal(typeof JSON.parse(await readFile(file, "utf8")).etag, "string");
    }
    const { countedCalls } = await startInSession();
    assert.ok(countedCalls.length <= MAX_REPEATED_CALLS);
  });

  it("only spends calls when the cache is damaged or cannot be written", async () => {
    await startInSession();
    const files = await listCacheFiles();
    assert.equal(files.length, ALLOWED_REPOSITORIES);
    await Promise.all(files.map((file) => writeFile(file, '{"etag":')));
    const damaged = await startInSession();
    const blocked = join(cacheHome, "not-a-folder");
    await writeFile(blocked, "");
    const unwritable = await startInSession({ cache: blocked });
    for (const { outcome, countedCalls } of [damaged, unwritable]) {
      assert.equal(outcome, "STARTED");
      assert.equal(countedCalls.length, UNCACHED_CALLS);
    }
  });
});
