import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyQueryHints } from "./query-hints.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: () => number, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)] as T;

function assertHintResult(
  sql: string,
  limits: { readonly maxDop?: number | undefined; readonly maxGrantPercent?: number | undefined },
  trial: number,
): void {
  const res = applyQueryHints(sql, limits);
  assert.equal(res.ok, true, `trial ${trial}: ${sql}`);
  if (!res.ok) {
    return;
  }
  if (limits.maxDop === undefined && limits.maxGrantPercent === undefined) {
    assert.equal(res.sql, sql);
    return;
  }
  if (limits.maxDop !== undefined) {
    assert.ok(res.sql.includes(`MAXDOP ${limits.maxDop}`), res.sql);
    assert.equal(/\bMAXDOP\s+0\b/.test(res.sql), false, res.sql);
  }
  if (limits.maxGrantPercent !== undefined) {
    assert.ok(res.sql.includes(`MAX_GRANT_PERCENT = ${limits.maxGrantPercent}`), res.sql);
    assert.equal(/\bMAX_GRANT_PERCENT\s*=\s*100\b/.test(res.sql), false, res.sql);
  }
}

describe("query OPTION hints", () => {
  it("leaves queries unchanged when neither maxDop nor maxGrantPercent is set", () => {
    const sql = "SELECT 1 AS a; -- comment";
    assert.deepEqual(applyQueryHints(sql, {}), { ok: true, sql });
  });

  it("appends MAXDOP and MAX_GRANT_PERCENT after stripping trailing semicolons and comments", () => {
    assert.deepEqual(applyQueryHints("SELECT 1 AS a", { maxDop: 2 }), {
      ok: true,
      sql: "SELECT 1 AS a\nOPTION (MAXDOP 2)",
    });
    assert.deepEqual(applyQueryHints("SELECT 1 AS a;; -- trailing\n", { maxGrantPercent: 25 }), {
      ok: true,
      sql: "SELECT 1 AS a\nOPTION (MAX_GRANT_PERCENT = 25)",
    });
    assert.deepEqual(
      applyQueryHints("SELECT 1 AS a /* outer /* inner */ */ ; ", {
        maxDop: 4,
        maxGrantPercent: 10.5,
      }),
      {
        ok: true,
        sql: "SELECT 1 AS a\nOPTION (MAXDOP 4, MAX_GRANT_PERCENT = 10.5)",
      },
    );
  });

  it("merges into existing OPTION clauses and overrides caller MAXDOP / MAX_GRANT_PERCENT", () => {
    const merged = applyQueryHints("SELECT * FROM dbo.items OPTION (RECOMPILE);", {
      maxDop: 2,
      maxGrantPercent: 20,
    });
    assert.deepEqual(merged, {
      ok: true,
      sql: "SELECT * FROM dbo.items\nOPTION (RECOMPILE, MAXDOP 2, MAX_GRANT_PERCENT = 20)",
    });

    const overridden = applyQueryHints(
      "SELECT * FROM dbo.items WHERE x = @x OPTION (OPTIMIZE FOR (@x = 1), MAXDOP 8, MAX_GRANT_PERCENT = 90, HASH JOIN)",
      { maxDop: 1, maxGrantPercent: 5 },
    );
    assert.deepEqual(overridden, {
      ok: true,
      sql: "SELECT * FROM dbo.items WHERE x = @x\nOPTION (OPTIMIZE FOR (@x = 1), HASH JOIN, MAXDOP 1, MAX_GRANT_PERCENT = 5)",
    });

    const partialOverride = applyQueryHints(
      "SELECT * FROM dbo.items OPTION (MAXDOP 8, MAX_GRANT_PERCENT=50)",
      { maxDop: 2 },
    );
    assert.deepEqual(partialOverride, {
      ok: true,
      sql: "SELECT * FROM dbo.items\nOPTION (MAX_GRANT_PERCENT=50, MAXDOP 2)",
    });
  });

  it("ignores OPTION inside strings, comments, and delimited identifiers, and handles multi-statement queries", () => {
    const literal = applyQueryHints(
      `SELECT 'OPTION (MAXDOP 8)' AS [OPTION], "OPTION" FROM dbo.t -- OPTION (RECOMPILE)`,
      { maxDop: 2 },
    );
    assert.deepEqual(literal, {
      ok: true,
      sql: `SELECT 'OPTION (MAXDOP 8)' AS [OPTION], "OPTION" FROM dbo.t\nOPTION (MAXDOP 2)`,
    });

    const multi = applyQueryHints("SELECT 1 AS first; SELECT 2 AS second, 3 AS third;", {
      maxDop: 2,
    });
    assert.deepEqual(multi, {
      ok: true,
      sql: "SELECT 1 AS first\nOPTION (MAXDOP 2);\nSELECT 2 AS second, 3 AS third\nOPTION (MAXDOP 2)",
    });
  });

  it("refuses malformed comments, strings, or OPTION clauses when hints are configured", () => {
    for (const bad of [
      "SELECT 'unterminated",
      "SELECT 1 /* unterminated",
      "SELECT 1 OPTION RECOMPILE",
      "SELECT 1 OPTION (RECOMPILE",
      "SELECT 1 OPTION (RECOMPILE) ORDER BY 1",
    ]) {
      assert.equal(applyQueryHints(bad, { maxDop: 2 }).ok, false, `must refuse: ${bad}`);
    }
  });

  it("enforces configured hints across randomized SELECT queries with narrow-PBT", () => {
    const rng = mulberry32(0x51a1_0011);
    const prefixes = ["", "WITH c AS (SELECT 1 AS a) ", "-- header\n", "/* note /* nested */ */\n"];
    const options = [
      "",
      " OPTION (RECOMPILE)",
      " OPTION (MAXDOP 0, FAST 10)",
      " OPTION (MAX_GRANT_PERCENT = 100, OPTIMIZE FOR (@p = 1))",
    ];
    const suffixes = ["", ";", ";;", " -- tail\n", "; /* tail */"];

    for (let trial = 0; trial < 120; trial += 1) {
      const maxDop = rng() < 0.7 ? 1 + Math.floor(rng() * 8) : undefined;
      const maxGrantPercent = rng() < 0.7 ? 5 + Math.floor(rng() * 40) : undefined;
      const sql = `${pick(rng, prefixes)}SELECT 1 AS [OPTION], 'OPTION (MAXDOP 9)' AS s FROM dbo.t${pick(rng, options)}${pick(rng, suffixes)}`;
      assertHintResult(sql, { maxDop, maxGrantPercent }, trial);
    }
  });
});
