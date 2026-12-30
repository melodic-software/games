import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { writesAcrossDatabases } from "./cross-database.ts";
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
import { tokenizeSql } from "./sql-lexer.ts";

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

  it("reads bracketed and double-quoted names identically to plain names in every statement", () => {
    const crossDbStatements = [
      "INSERT INTO zeta_db.dbo.zeta_t (a) VALUES (1)",
      "UPDATE zeta_db.dbo.zeta_t SET a = 1",
      "DELETE FROM zeta_db.dbo.zeta_t WHERE a = 1",
      "MERGE INTO zeta_db.dbo.zeta_t AS tgt USING dbo.src AS s ON tgt.id = s.id WHEN MATCHED THEN DELETE",
      "UPDATE t SET a = 1 FROM zeta_db.dbo.zeta_t AS t",
      "DELETE t FROM zeta_db.dbo.zeta_t AS t",
      "WITH c AS (SELECT * FROM zeta_db.dbo.zeta_t) UPDATE c SET a = 1",
      "SELECT * INTO zeta_db.dbo.zeta_t FROM dbo.src",
      "CREATE TABLE zeta_db.dbo.zeta_t (id int)",
      "ALTER TABLE zeta_db.dbo.zeta_t ADD x int",
      "DROP TABLE IF EXISTS zeta_db.dbo.zeta_t",
      "TRUNCATE TABLE zeta_db.dbo.zeta_t",
      "DROP SEQUENCE IF EXISTS zeta_db.dbo.zeta_seq",
      "DROP EXTERNAL TABLE zeta_db.dbo.zeta_ext",
      "CREATE INDEX ix_z ON zeta_db.dbo.zeta_t (id)",
      "CREATE SYNONYM dbo.local_syn FOR zeta_db.dbo.zeta_t",
      "SELECT NEXT VALUE FOR zeta_db.dbo.zeta_seq",
      "RECEIVE TOP (1) * FROM zeta_db.dbo.zeta_q",
      "DBCC CHECKIDENT (zeta_db.dbo.zeta_t, RESEED, 0)",
      "CREATE VIEW dbo.v AS SELECT * FROM zeta_db.dbo.zeta_t",
    ];
    const plain = /(?<!['[])zeta_db\.dbo\.(\w+)/g;
    const isCrossDb = (sql: string): boolean => {
      const lexed = tokenizeSql(sql);
      assert.ok("tokens" in lexed, `must tokenize: ${sql}`);
      return writesAcrossDatabases(lexed.tokens);
    };
    const variants = (text: string): string[] => [
      text,
      text.replace(plain, "[zeta_db].[dbo].[$1]"),
      text.replace(plain, '"zeta_db"."dbo"."$1"'),
      text.replace(plain, '[zeta_db].dbo."$1"'),
    ];
    for (const sql of crossDbStatements.flatMap(variants)) {
      assert.equal(isCrossDb(sql), true, `cross-db must refuse: ${sql}`);
    }
    for (const sql of [
      "DBCC CHECKIDENT ('zeta_db..zeta_t')",
      "DBCC CHECKIDENT (N'zeta_db..zeta_t')",
      "DBCC CHECKIDENT ([zeta_db].dbo.zeta_t, RESEED, 0)",
      "DBCC CHECKIDENT ([zeta_db]..[zeta_t])",
      'DBCC CHECKIDENT ("zeta_db".."zeta_t")',
    ]) {
      assert.equal(isCrossDb(sql), true, `DBCC cross-db must refuse: ${sql}`);
    }
    for (const sql of [
      "DBCC CHECKIDENT ('dbo.orders')",
      "DBCC CHECKIDENT ([orders]); DBCC CHECKIDENT ([dbo].[orders], RESEED, 0)",
      'DBCC CHECKIDENT ("orders"); DBCC CHECKIDENT ("dbo"."orders", RESEED, 0)',
      "DROP SEQUENCE IF EXISTS dbo.orders_seq; DROP EXTERNAL TABLE dbo.orders_ext",
      "UPDATE [dbo].[orders] SET a = 1",
      'DELETE FROM "dbo"."orders" WHERE id = 1',
      'INSERT INTO [dbo]."orders" (a) VALUES (1)',
    ]) {
      assert.equal(isCrossDb(sql), false, `in-database name must pass: ${sql}`);
    }
  });

  it("refuses cross-database DML in prepareWrite across plain, bracketed, quoted, and mixed forms", () => {
    const plain = /(?<!['[])zeta_db\.dbo\.(\w+)/g;
    const dmlStatements = [
      "INSERT INTO zeta_db.dbo.zeta_t (a) VALUES (1)",
      "UPDATE zeta_db.dbo.zeta_t SET a = 1",
      "DELETE FROM zeta_db.dbo.zeta_t WHERE a = 1",
      "MERGE INTO zeta_db.dbo.zeta_t AS tgt USING dbo.src AS s ON tgt.id = s.id WHEN MATCHED THEN DELETE",
      "UPDATE t SET a = 1 FROM zeta_db.dbo.zeta_t AS t",
      "DELETE t FROM zeta_db.dbo.zeta_t AS t",
      "WITH c AS (SELECT * FROM zeta_db.dbo.zeta_t) UPDATE c SET a = 1",
    ];
    const forms = dmlStatements.flatMap((dml) => [
      dml,
      dml.replace(plain, "[zeta_db].[dbo].[$1]"),
      dml.replace(plain, '"zeta_db"."dbo"."$1"'),
      dml.replace(plain, "[zeta_db]..[$1]"),
    ]);
    for (const form of forms) {
      const prepared = prepareWrite(form, 1);
      assert.equal(prepared.ok, false, `prepareWrite must refuse cross-db: ${form}`);
      if (!prepared.ok) {
        assert.match(prepared.reason, /cross-database-write/);
      }
    }
    for (const okDml of [
      "UPDATE [dbo].[orders] SET a = 1",
      'UPDATE "dbo"."orders" SET a = 1',
      'INSERT INTO [dbo]."orders" (a) VALUES (1)',
      "DELETE FROM [orders] WHERE id = 1",
    ]) {
      assert.equal(prepareWrite(okDml, 1).ok, true, `prepareWrite must accept: ${okDml}`);
    }
  });
});
