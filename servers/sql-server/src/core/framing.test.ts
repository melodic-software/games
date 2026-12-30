import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  COMMIT_BATCH,
  type DmlKind,
  GUARD_REFUSALS,
  guardBatch,
  impersonateBatch,
  prepareWrite,
  revertBatch,
  writeBatch,
} from "./framing.ts";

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

function randomValidDml(rng: () => number): {
  readonly sql: string;
  readonly kind: DmlKind;
} {
  const comment = pick(rng, [
    "",
    "-- comment with ; OUTPUT TOP SELECT INTO\n",
    "-- comment ending with CR\r",
    "/* block ; OUTPUT /* nested ; DROP */ */\n",
  ]);
  const cte = rng() < 0.35 ? "WITH cte AS (SELECT id FROM dbo.src WHERE note <> '; OUTPUT') " : "";
  const quoted = pick(rng, ["'semi;colon'", "'OUTPUT ''quoted'''", "'TOP (5)'"]);
  const semi = rng() < 0.5 ? ";" : "";
  const kind = pick<DmlKind>(rng, ["INSERT", "UPDATE", "DELETE", "MERGE"]);
  if (kind === "INSERT") {
    return {
      sql: `${comment}${cte}INSERT INTO [dbo].[t;1] (a, b) VALUES (1, ${quoted})${semi}`,
      kind,
    };
  }
  if (kind === "UPDATE") {
    return {
      sql: `${comment}${cte}UPDATE dbo.items SET label = ${quoted} WHERE id = (1 + 2)${semi}`,
      kind,
    };
  }
  if (kind === "DELETE") {
    return {
      sql: `${comment}${cte}DELETE FROM dbo.items WHERE label = ${quoted}${semi}`,
      kind,
    };
  }
  return {
    sql: `${comment}${cte}MERGE INTO dbo.items AS tgt USING dbo.src AS s ON tgt.id = s.id WHEN MATCHED THEN UPDATE SET tgt.label = ${quoted} WHEN NOT MATCHED THEN INSERT (id, label) VALUES (s.id, ${quoted})${semi}`,
    kind,
  };
}

describe("single-DML framing narrow-PBT", () => {
  it("accepts generated valid single-DML statements and builds guarded write batches", () => {
    const rng = mulberry32(0x51a1_0001);
    for (let trial = 0; trial < 120; trial += 1) {
      const { sql, kind } = randomValidDml(rng);
      const expectedRows = Math.floor(rng() * 500);
      const prepared = prepareWrite(sql, expectedRows);
      assert.equal(prepared.ok, true, `expected valid DML on trial ${trial}: ${sql}`);
      if (!prepared.ok) {
        continue;
      }
      assert.equal(prepared.kind, kind);
      assert.equal(prepared.bound, expectedRows + 1);
      assert.ok(prepared.statement.includes(`TOP (${expectedRows + 1})`));

      const unapproved = rng() < 0.5;
      const batch = writeBatch(prepared.statement, expectedRows, prepared.kind, { unapproved });
      assert.ok(batch.includes("BEGIN TRANSACTION;"));
      assert.ok(batch.includes("ROWCOUNT_BIG()"));
      assert.ok(batch.includes(`IF @affected <> ${expectedRows} ROLLBACK TRANSACTION;`));
      assert.ok(batch.includes(`THROW ${GUARD_REFUSALS.insteadOf.number}`));
      assert.equal(batch.includes(`THROW ${GUARD_REFUSALS.linkedServer.number}`), unapproved);
    }
  });

  it("rejects multi-statement, OUTPUT, top-level TOP, SELECT INTO, and unbalanced parens", () => {
    const rng = mulberry32(0x51a1_0002);
    for (let trial = 0; trial < 100; trial += 1) {
      const { sql } = randomValidDml(rng);
      const bare = sql.replace(/;\s*$/, "");
      assert.equal(prepareWrite(`${bare}; DELETE FROM dbo.other`, 1).ok, false);
      assert.equal(prepareWrite(`${bare} OUTPUT deleted.id`, 1).ok, false);
      assert.equal(prepareWrite(`${bare} (`, 1).ok, false);
      assert.equal(prepareWrite(`${bare} )`, 1).ok, false);
    }
    const alwaysRefused = [
      "",
      "   -- only comment",
      "SELECT * FROM dbo.items",
      "SELECT * INTO dbo.copy FROM dbo.items",
      "INSERT INTO dbo.a SELECT * INTO dbo.b FROM dbo.c",
      "UPDATE TOP (5) dbo.items SET x = 1",
      "DELETE TOP (1) FROM dbo.items",
      "INSERT TOP (2) INTO dbo.items VALUES (1)",
      "MERGE TOP (1) INTO dbo.items USING dbo.s ON 1=1 WHEN MATCHED THEN DELETE",
      "UPDATE dbo.items SET x = 1 /* unterminated",
      "UPDATE dbo.items SET x = 'unterminated",
      "EXEC dbo.my_proc",
      "DROP TABLE dbo.items",
      "WITH c AS (SELECT 1 AS a) SELECT * FROM c",
    ];
    for (const bad of alwaysRefused) {
      assert.equal(prepareWrite(bad, 1).ok, false, `must refuse: ${bad}`);
    }
    assert.equal(prepareWrite("DELETE FROM dbo.items WHERE id = 1", -1).ok, false);
    assert.equal(prepareWrite("DELETE FROM dbo.items WHERE id = 1", 1.5).ok, false);
  });

  it("terminates line comments on CR/LS/PS and blocks RETURN and other T-SQL statements", () => {
    const rng = mulberry32(0x51a1_0009);
    const breaks = ["\r", "\n", "\u2028", "\u2029"] as const;
    for (let trial = 0; trial < 40; trial += 1) {
      const brk = pick(rng, breaks);
      const smuggled = `UPDATE dbo.t SET a = 1 --comment${brk}; DROP TABLE dbo.t; COMMIT; --`;
      assert.equal(prepareWrite(smuggled, 1).ok, false, `must refuse smuggled: ${smuggled}`);
      const smuggledNoSemi = `UPDATE dbo.t SET a = 1 --comment${brk}RETURN`;
      assert.equal(prepareWrite(smuggledNoSemi, 1).ok, false);
    }

    const forbiddenStatements = [
      "RETURN",
      "WRITETEXT",
      "UPDATETEXT",
      "SETUSER",
      "RECONFIGURE",
      "CHECKPOINT",
      "WHILE",
      "IF",
      "GOTO",
      "PRINT",
      "SAVE",
      "OPEN",
      "FETCH",
      "CLOSE",
      "DEALLOCATE",
      "READTEXT",
    ] as const;
    for (const kw of forbiddenStatements) {
      const { sql } = randomValidDml(rng);
      const bare = sql.replace(/;\s*$/, "");
      assert.equal(prepareWrite(`${bare} ${kw}`, 1).ok, false, `must refuse trailing ${kw}`);
      assert.equal(
        prepareWrite(`UPDATE dbo.t SET a = 1 ${kw}`, 1).ok,
        false,
        `must refuse UPDATE ... ${kw}`,
      );
    }
  });

  it("allows INSERT ... SELECT ... UNION ALL SELECT while rejecting invalid set-op SELECT queries", () => {
    const rng = mulberry32(0x51a1_000a);
    const setOps = ["UNION", "UNION ALL", "INTERSECT", "EXCEPT"] as const;
    for (let trial = 0; trial < 40; trial += 1) {
      const op1 = pick(rng, setOps);
      const op2 = pick(rng, setOps);
      const sql = `INSERT INTO dbo.t (a) SELECT 1 ${op1} SELECT 2 ${op2} SELECT 3`;
      const prepared = prepareWrite(sql, 3);
      assert.equal(prepared.ok, true, `expected valid set-op INSERT: ${sql}`);
      if (prepared.ok) {
        assert.equal(prepared.kind, "INSERT");
        assert.equal(prepared.bound, 4);
      }
    }
    assert.equal(prepareWrite("INSERT INTO dbo.t (a) SELECT 1 UNION ALL SELECT 2", 2).ok, true);
    assert.equal(prepareWrite("UPDATE dbo.t SET a = 1 UNION ALL SELECT 2", 1).ok, false);
    assert.equal(prepareWrite("INSERT INTO dbo.t (a) VALUES (1) UNION ALL SELECT 2", 2).ok, false);
    assert.equal(
      prepareWrite("INSERT INTO dbo.t (a) SELECT 1 UNION ALL SELECT 2 INTO dbo.copy", 2).ok,
      false,
    );
  });

  it("builds guardBatch, COMMIT_BATCH, impersonateBatch, and revertBatch cleanly", () => {
    const guard = guardBatch(5_000, {
      deadlockPriority: "LOW",
      expect: { serverName: "db'srv", engineEdition: 3 },
    });
    assert.ok(guard.includes("SET IMPLICIT_TRANSACTIONS OFF;"));
    assert.ok(guard.includes("SET XACT_ABORT ON;"));
    assert.ok(guard.includes("SET TRANSACTION ISOLATION LEVEL READ COMMITTED;"));
    assert.ok(guard.includes("SET LOCK_TIMEOUT 5000;"));
    assert.ok(guard.includes("ORIGINAL_LOGIN() <> SUSER_SNAME()"));
    assert.ok(guard.includes("N'db''srv'"));
    assert.ok(guard.includes("<> 3"));
    assert.ok(COMMIT_BATCH.includes("COMMIT TRANSACTION"));
    assert.ok(impersonateBatch("app'reader").includes("N'app''reader'"));
    assert.ok(revertBatch("app]db", "0x01").includes("[app]]db]"));
  });
});
