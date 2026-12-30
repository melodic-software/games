import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseConfig } from "./config.ts";
import { ToolInputError } from "./outcomes.ts";
import { compileAllowList } from "./patterns.ts";
import {
  approvalOptOutProblems,
  bindAllowList,
  checkWritePolicy,
  resolveTarget,
} from "./policy.ts";
import { createPreviewTokenStore } from "./preview-tokens.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHARS = "abc123_-";

function randomCandidate(rng: () => number, prefix: string): string {
  const len = 2 + Math.floor(rng() * 8);
  let name = rng() < 0.5 ? prefix : "";
  while (name.length < len) {
    name += CHARS[Math.floor(rng() * CHARS.length)];
  }
  return name;
}

describe("allow-list and policy totality narrow-PBT", () => {
  it("matches wildcard database patterns identically to equivalent regexes", () => {
    const rng = mulberry32(0x51a1_0006);
    for (let trial = 0; trial < 120; trial += 1) {
      const prefix = `${CHARS[Math.floor(rng() * CHARS.length)]}${CHARS[Math.floor(rng() * CHARS.length)]}`;
      const pattern = `${prefix}${rng() < 0.5 ? "*" : "?"}_${rng() < 0.5 ? "a" : "*"}`;
      const allow = compileAllowList([pattern]);
      const regex = new RegExp(`^${pattern.replaceAll("*", ".*").replaceAll("?", ".")}$`, "su");

      for (let i = 0; i < 10; i += 1) {
        const name = randomCandidate(rng, prefix);
        assert.equal(allow(name), regex.test(name), `pattern=${pattern} name=${name}`);
      }
      assert.equal(allow(`${prefix}_a;DROP`), false);
      assert.equal(allow(`${prefix}_a `), false);
    }
  });

  it("refuses ambiguous targets, out-of-range expectedRows, and invalid approval opt-outs", () => {
    const config = parseConfig({
      schemaVersion: 1,
      environments: {
        alpha: {
          server: "alpha.example.test",
          databases: ["app_a", "app_b"],
          defaultDatabase: "app_a",
          expect: { serverName: "alpha" },
          auth: {
            type: "sql-login",
            user: { env: "RO_A" },
            password: { env: "RO_AP" },
          },
          write: {
            mode: "approve",
            maxRows: 25,
            auth: {
              type: "sql-login",
              user: { env: "RW_A" },
              password: { env: "RW_AP" },
            },
          },
        },
        localdb: {
          server: "127.0.0.1",
          local: true,
          databases: ["dev_*"],
          expect: { serverName: "local-sql" },
          auth: {
            type: "sql-login",
            user: { env: "RO_L" },
            password: { env: "RO_LP" },
          },
          write: {
            mode: "approve",
            maxRows: 10,
            auth: {
              type: "sql-login",
              user: { env: "RW_L" },
              password: { env: "RW_LP" },
            },
          },
        },
      },
    });

    const envs = bindAllowList(config, ["alpha", "localdb"], { write: true });
    assert.throws(
      () => resolveTarget({ environments: envs }),
      (e: unknown) => e instanceof ToolInputError && e.code === "environment-required",
    );
    assert.throws(
      () => resolveTarget({ environments: envs, environment: "nope" }),
      (e: unknown) => e instanceof ToolInputError && e.code === "environment-not-allowed",
    );
    assert.throws(
      () =>
        resolveTarget({
          environments: envs,
          environment: "alpha",
          isWrite: true,
        }),
      (e: unknown) => e instanceof ToolInputError && e.code === "database-required",
    );
    assert.throws(
      () =>
        resolveTarget({
          environments: envs,
          environment: "localdb",
          isWrite: false,
        }),
      (e: unknown) => e instanceof ToolInputError && e.code === "database-required",
    );
    assert.throws(
      () =>
        resolveTarget({
          environments: envs,
          environment: "alpha",
          database: "other",
        }),
      (e: unknown) => e instanceof ToolInputError && e.code === "database-not-allowed",
    );

    const alpha = envs.get("alpha");
    assert.ok(alpha !== undefined);
    for (const badRows of [-1, 26, 1000, 1.5]) {
      assert.throws(
        () =>
          checkWritePolicy({
            binding: alpha,
            writeEnabled: true,
            expectedRows: badRows,
          }),
        (e: unknown) => e instanceof ToolInputError && e.code === "expected-rows-above-max",
      );
    }
    assert.throws(
      () =>
        checkWritePolicy({
          binding: alpha,
          writeEnabled: false,
          expectedRows: 1,
        }),
      (e: unknown) => e instanceof ToolInputError && e.code === "write-not-opted-in",
    );

    assert.equal(approvalOptOutProblems(config, ["localdb"], { write: true }).length, 0);
    assert.ok(approvalOptOutProblems(config, ["localdb"], { write: false }).length > 0);
    assert.ok(approvalOptOutProblems(config, ["alpha"], { write: true }).length > 0);
  });

  it("issues single-use preview tokens bound to env, database, sql, and expectedRows", () => {
    const store = createPreviewTokenStore();
    const key = {
      environment: "dev",
      database: "app",
      sql: "DELETE FROM dbo.t WHERE id = 1",
      expectedRows: 1,
    };
    const token = store.issue(key, { now: 1_000, lifetimeMs: 5_000 });
    assert.equal(store.take(token, { ...key, expectedRows: 2 }, { now: 2_000 }), "mismatch");
    assert.equal(store.take(token, key, { now: 2_000 }), "mismatch");

    const token2 = store.issue(key, { now: 1_000, lifetimeMs: 5_000 });
    assert.equal(store.take(token2, key, { now: 7_000 }), "expired");

    const token3 = store.issue(key, { now: 1_000, lifetimeMs: 5_000 });
    assert.equal(store.take(token3, key, { now: 3_000 }), "ok");
    assert.equal(store.take(token3, key, { now: 3_000 }), "mismatch");
  });

  it("inherits defaults.write.mode and defaults.write.maxRows without Zod defaults clobbering them", () => {
    const rng = mulberry32(0x51a1_000c);
    const modes = [undefined, "off", "approve"] as const;
    const maybe = <T>(cond: boolean, obj: T): Partial<T> => (cond ? obj : {});
    for (let trial = 0; trial < 40; trial += 1) {
      const defMode = modes[Math.floor(rng() * modes.length)];
      const envMode = modes[Math.floor(rng() * modes.length)];
      const defMax = rng() < 0.7 ? 1 + Math.floor(rng() * 50) : undefined;
      const envMax = rng() < 0.5 ? 1 + Math.floor(rng() * 20) : undefined;
      const config = parseConfig({
        schemaVersion: 1,
        defaults: {
          write: {
            ...maybe(defMode !== undefined, { mode: defMode }),
            ...maybe(defMax !== undefined, { maxRows: defMax }),
          },
        },
        environments: {
          dev: {
            server: "db.example.test",
            databases: ["app"],
            expect: { serverName: "srv-dev" },
            auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
            write: {
              auth: { type: "sql-login", user: { env: "RW_U" }, password: { env: "RW_P" } },
              ...maybe(envMode !== undefined, { mode: envMode }),
              ...maybe(envMax !== undefined, { maxRows: envMax }),
            },
          },
        },
      });
      const bound = bindAllowList(config, ["dev"], { write: true }).get("dev");
      assert.ok(bound?.write !== undefined);
      const expectedMode = envMode ?? defMode ?? "off";
      const expectedMax = envMax ?? defMax ?? 100;
      assert.equal(bound.write.mode, expectedMode);
      assert.equal(bound.write.maxRows, expectedMax);
      assert.equal(
        approvalOptOutProblems(config, ["dev"], { write: true }).length > 0,
        expectedMode === "approve",
      );
    }
  });
});
