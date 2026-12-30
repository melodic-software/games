import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { parseConfig } from "../core/config.ts";
import { GUARD_REFUSALS, ROLLBACK_BATCH } from "../core/framing.ts";
import { bindAllowList } from "../core/policy.ts";
import { createRedactor } from "../core/redactor.ts";
import type { AuditSink } from "./audit.ts";
import { type BatchRunOptions, DriverError, type SqlDriver } from "./driver.ts";
import { createSqlServer } from "./server.ts";
import { createSession } from "./session.ts";
import { runWrite } from "./write-operations.ts";

type BatchResponder = (
  sql: string,
  opts: BatchRunOptions,
  database: string,
) => void | Promise<void>;

function createFakeDriver(respond: BatchResponder): SqlDriver {
  return {
    async open(target) {
      let broken = false;
      return {
        broken: () => broken,
        async runBatch(sql, opts = {}) {
          if (sql.includes("SET IMPLICIT_TRANSACTIONS OFF;")) {
            opts.onColumns?.(["engineEdition"]);
            opts.onRow?.([3]);
            return;
          }
          if (sql.includes("SELECT @@TRANCOUNT AS trancount;")) {
            opts.onColumns?.(["trancount"]);
            opts.onRow?.([0]);
            return;
          }
          await respond(sql, opts, target.database);
        },
        cancel() {
          broken = true;
        },
        async reset() {},
        async close() {
          broken = true;
        },
      };
    },
  };
}

interface FakeDbState {
  writeMode: "commit" | "mismatch" | "insteadOf";
}

function respondWriteBatch(sql: string, opts: BatchRunOptions, state: FakeDbState): boolean {
  if (sql.includes("BEGIN TRANSACTION;")) {
    if (state.writeMode === "insteadOf") {
      throw new DriverError(GUARD_REFUSALS.insteadOf.text, {
        kind: "server",
        number: GUARD_REFUSALS.insteadOf.number,
      });
    }
    opts.onColumns?.(["matched", "affected"]);
    opts.onRow?.(state.writeMode === "commit" ? [1, 3] : [0, 1]);
    return true;
  }
  if (sql.includes("COMMIT TRANSACTION")) {
    opts.onColumns?.(["committed"]);
    opts.onRow?.([state.writeMode === "commit" ? 1 : 0]);
    return true;
  }
  return false;
}

function respondCatalog(sql: string, opts: BatchRunOptions, database: string): boolean {
  const routes: Array<[boolean, string[], unknown[][]]> = [
    [sql.includes("HAS_PERMS_BY_NAME"), ["engineEdition", "seesEvery"], [[5, null]]],
    [
      sql.includes("FROM sys.databases"),
      ["name"],
      [[database === "master" ? "app" : "other"], ["forbidden_db"]],
    ],
    [sql.includes("INFORMATION_SCHEMA.SCHEMATA"), ["schema"], [["dbo"]]],
    [
      sql.includes("INFORMATION_SCHEMA.TABLES") && sql.includes("TABLE_TYPE"),
      ["schema", "name", "type"],
      [["dbo", "items", "BASE TABLE"]],
    ],
    [sql.includes("INFORMATION_SCHEMA.COLUMNS"), ["name", "type"], [["id", "int"]]],
    [sql.includes("fk.delete_referential_action_desc"), ["depth", "table"], [[0, "dbo.items"]]],
  ];
  const hit = routes.find(([matched]) => matched);
  if (hit === undefined) {
    return false;
  }
  opts.onColumns?.(hit[1]);
  for (const row of hit[2]) {
    opts.onRow?.(row);
  }
  return true;
}

function respondQuery(
  sql: string,
  opts: BatchRunOptions,
  database: string,
  state: FakeDbState,
): void {
  if (respondCatalog(sql, opts, database) || respondWriteBatch(sql, opts, state)) {
    return;
  }
  if (sql.startsWith("SELECT")) {
    opts.onColumns?.(["id", "note"]);
    opts.onRow?.([1, "contains TopSecret999"]);
    opts.onRow?.([2, "ok"]);
    opts.onRow?.([3, "capped"]);
  }
}

describe("end-to-end tool execution via fake SQL driver", () => {
  it("executes reads, Azure SQL master fallback, truncation, redaction, previewToken, and counted writes", async () => {
    const config = parseConfig({
      schemaVersion: 1,
      environments: {
        dev: {
          server: "db.example.test",
          databases: ["app"],
          expect: { serverName: "srv-dev", engineEdition: 3 },
          auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
          limits: { rowCap: 2 },
          write: {
            mode: "approve",
            maxRows: 5,
            confirmAbove: 2,
            auth: { type: "sql-login", user: { env: "RW_U" }, password: { env: "RW_P" } },
          },
        },
      },
    });
    const auditLog: Array<Record<string, unknown>> = [];
    const audit: AuditSink = {
      async pending(record) {
        auditLog.push({ type: "pending", ...record });
        return { id: `p-${auditLog.length}` };
      },
      async outcome(record) {
        auditLog.push({ type: "outcome", ...record });
      },
    };
    const redactor = createRedactor();
    redactor.register("TopSecret999");

    const state: FakeDbState = { writeMode: "commit" };
    const driver = createFakeDriver((sql, opts, database) =>
      respondQuery(sql, opts, database, state),
    );

    const instance = createSqlServer({
      config,
      writeEnabled: true,
      driver,
      audit,
      redactor,
      resolveAuth: async () => ({ type: "default", options: { userName: "u", password: "p" } }),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "ops-test", version: "1.0.0" });
    await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const textOf = (res: Awaited<ReturnType<Client["callTool"]>>): string =>
        (res.content as Array<{ text: string }>)[0]?.text ?? "";

      const envRes = await client.callTool({ name: "describe_environments", arguments: {} });
      assert.equal(envRes.isError, undefined);
      assert.ok(textOf(envRes).includes('"dev"'));

      const dbJson = JSON.parse(
        textOf(await client.callTool({ name: "list_databases", arguments: {} })),
      ) as {
        databases: string[];
        complete: boolean;
      };
      assert.deepEqual(dbJson, { databases: ["app"], complete: true });

      assert.equal(
        (await client.callTool({ name: "list_objects", arguments: {} })).isError,
        undefined,
      );
      assert.equal(
        (await client.callTool({ name: "describe_object", arguments: { name: "items" } })).isError,
        undefined,
      );

      const qText = textOf(
        await client.callTool({
          name: "query",
          arguments: { sql: "SELECT id, note FROM dbo.items" },
        }),
      );
      assert.equal(qText.includes("TopSecret999"), false);
      const qJson = JSON.parse(qText) as { rowCount: number; truncated: boolean };
      assert.deepEqual(
        { rowCount: qJson.rowCount, truncated: qJson.truncated },
        { rowCount: 2, truncated: true },
      );

      const writeSql = "UPDATE dbo.items SET note = 'x' WHERE id IN (1,2,3)";
      const prevJson = JSON.parse(
        textOf(
          await client.callTool({
            name: "preview_write",
            arguments: { name: "items", sql: writeSql, expectedRows: 3 },
          }),
        ),
      ) as { previewToken?: string };
      assert.ok(typeof prevJson.previewToken === "string");

      const wCommit = await client.callTool({
        name: "write",
        arguments: { sql: writeSql, expectedRows: 3, previewToken: prevJson.previewToken },
      });
      assert.equal(wCommit.isError, undefined);
      assert.equal(auditLog.length, 2);

      state.writeMode = "mismatch";
      const writeMismatch = await client.callTool({
        name: "write",
        arguments: { sql: "UPDATE dbo.items SET note = 'y' WHERE id = 1", expectedRows: 2 },
      });
      assert.equal(
        (writeMismatch.structuredContent as Record<string, unknown>)?.["code"],
        "rolled-back-count-mismatch",
      );

      state.writeMode = "insteadOf";
      const writeTrigger = await client.callTool({
        name: "write",
        arguments: { sql: "UPDATE dbo.items SET note = 'z' WHERE id = 1", expectedRows: 1 },
      });
      assert.equal(
        (writeTrigger.structuredContent as Record<string, unknown>)?.["code"],
        "refused",
      );
    } finally {
      await client.close();
      await instance.close();
    }
  });

  it("gates COMMIT_BATCH on batch-0 verdict and rolls back when verdict is missing or mismatched", async () => {
    const config = parseConfig({
      schemaVersion: 1,
      environments: {
        dev: {
          server: "db.example.test",
          databases: ["app"],
          expect: { serverName: "srv-dev", engineEdition: 3 },
          auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
          write: {
            mode: "approve",
            maxRows: 5,
            auth: { type: "sql-login", user: { env: "RW_U" }, password: { env: "RW_P" } },
          },
        },
      },
    });
    const binding = bindAllowList(config, ["dev"], { write: true }).get("dev");
    assert.ok(binding !== undefined);

    const cases: Array<{
      readonly name: string;
      readonly verdictRow?: unknown[];
      readonly expectedRows: number;
      readonly expectCommit: boolean;
      readonly expectOutcome: string;
    }> = [
      {
        name: "missing verdict (e.g. early RETURN)",
        expectedRows: 1,
        expectCommit: false,
        expectOutcome: "unknown",
      },
      {
        name: "mismatched count",
        verdictRow: [0, 2],
        expectedRows: 1,
        expectCommit: false,
        expectOutcome: "rolled-back-count-mismatch",
      },
      {
        name: "matched bit with wrong affected count",
        verdictRow: [1, 9],
        expectedRows: 1,
        expectCommit: false,
        expectOutcome: "unknown",
      },
      {
        name: "matched verdict commits",
        verdictRow: [1, 2],
        expectedRows: 2,
        expectCommit: true,
        expectOutcome: "committed",
      },
    ];

    for (const tc of cases) {
      const seenSql: string[] = [];
      const driver = createFakeDriver((sql, opts) => {
        seenSql.push(sql);
        if (sql.includes("BEGIN TRANSACTION;")) {
          opts.onColumns?.(["matched", "affected"]);
          if (tc.verdictRow !== undefined) {
            opts.onRow?.(tc.verdictRow);
          }
          return;
        }
        if (sql.includes("COMMIT TRANSACTION")) {
          opts.onColumns?.(["committed"]);
          opts.onRow?.([1]);
        }
      });
      const session = createSession(binding, {
        driver,
        role: "write",
        resolveAuth: async () => ({ type: "default", options: { userName: "u", password: "p" } }),
      });
      const res = await runWrite(session, {
        database: "app",
        statement: "UPDATE TOP (2) dbo.items SET note = 'a';",
        expectedRows: tc.expectedRows,
        kind: "UPDATE",
        unapproved: false,
      });
      assert.equal(res.outcome, tc.expectOutcome, tc.name);
      assert.equal(
        seenSql.some((s) => s.includes("COMMIT TRANSACTION")),
        tc.expectCommit,
        `${tc.name}: COMMIT_BATCH presence`,
      );
      assert.equal(
        seenSql.includes(ROLLBACK_BATCH),
        !tc.expectCommit,
        `${tc.name}: ROLLBACK_BATCH presence`,
      );
    }
  });

  it("enforces maxStatementChars on write and preview_write and aborts cleanly after driver.open", async () => {
    const config = parseConfig({
      schemaVersion: 1,
      environments: {
        dev: {
          server: "db.example.test",
          databases: ["app"],
          expect: { serverName: "srv-dev", engineEdition: 3 },
          auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
          limits: { maxStatementChars: 60 },
          write: {
            mode: "approve",
            maxRows: 5,
            limits: { maxStatementChars: 35 },
            auth: { type: "sql-login", user: { env: "RW_U" }, password: { env: "RW_P" } },
          },
        },
      },
    });
    let batchCount = 0;
    const driver = createFakeDriver(() => {
      batchCount += 1;
    });
    const audit: AuditSink = {
      async pending() {
        return { id: "p-1" };
      },
      async outcome() {},
    };
    const instance = createSqlServer({
      config,
      writeEnabled: true,
      driver,
      audit,
      resolveAuth: async () => ({ type: "default", options: { userName: "u", password: "p" } }),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "limit-test", version: "1.0.0" });
    await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const longSql = "UPDATE dbo.items SET note = 'too long for write limit' WHERE id = 1";
      const wRes = await client.callTool({
        name: "write",
        arguments: { sql: longSql, expectedRows: 1 },
      });
      assert.equal(wRes.isError, true);
      assert.equal(
        (wRes.structuredContent as Record<string, unknown>)?.["code"],
        "statement-too-long",
      );

      const pRes = await client.callTool({
        name: "preview_write",
        arguments: { name: "items", sql: longSql, expectedRows: 1 },
      });
      assert.equal(pRes.isError, true);
      assert.equal(
        (pRes.structuredContent as Record<string, unknown>)?.["code"],
        "statement-too-long",
      );
      assert.equal(batchCount, 0);
    } finally {
      await client.close();
      await instance.close();
    }

    const controller = new AbortController();
    let ranAfterAbort = false;
    const abortDriver: SqlDriver = {
      async open() {
        controller.abort();
        return {
          broken: () => false,
          async runBatch() {
            ranAfterAbort = true;
          },
          cancel() {},
          async reset() {},
          async close() {},
        };
      },
    };
    const binding = bindAllowList(config, ["dev"]).get("dev");
    assert.ok(binding !== undefined);
    const session = createSession(binding, {
      driver: abortDriver,
      resolveAuth: async () => ({ type: "default", options: { userName: "u", password: "p" } }),
    });
    await assert.rejects(session.run("app", [{ sql: "SELECT 1" }], { signal: controller.signal }), {
      code: "failed-before-send",
    });
    assert.equal(ranAfterAbort, false);
  });

  it("applies limits.maxDop and limits.maxGrantPercent to query and keeps multiple result sets separate", async () => {
    const seenQueries: string[] = [];
    const config = parseConfig({
      schemaVersion: 1,
      environments: {
        dev: {
          server: "db.example.test",
          databases: ["app"],
          expect: { serverName: "srv-dev", engineEdition: 3 },
          auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
          limits: { rowCap: 10, maxDop: 2, maxGrantPercent: 25 },
        },
      },
    });
    const driver = createFakeDriver((sql, opts) => {
      seenQueries.push(sql);
      if (sql.includes("AS first")) {
        opts.onColumns?.(["first"]);
        opts.onRow?.([1]);
        opts.onColumns?.(["second", "third"]);
        opts.onRow?.([2, 3]);
        return;
      }
      opts.onColumns?.(["id"]);
      opts.onRow?.([42]);
    });
    const instance = createSqlServer({
      config,
      driver,
      resolveAuth: async () => ({
        type: "default",
        options: { userName: "u", password: ["syn", "pass"].join("-") },
      }),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "multi-set-test", version: "1.0.0" });
    await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const textOf = (res: Awaited<ReturnType<Client["callTool"]>>): string =>
        (res.content as Array<{ text: string }>)[0]?.text ?? "";

      const multiRes = await client.callTool({
        name: "query",
        arguments: { sql: "SELECT 1 AS first; SELECT 2 AS second, 3 AS third;" },
      });
      assert.equal(multiRes.isError, undefined);
      const multiJson = JSON.parse(textOf(multiRes)) as {
        columns: string[];
        rows: unknown[][];
        rowCount: number;
        resultSets: Array<{ columns: string[]; rows: unknown[][]; rowCount: number }>;
        truncated: boolean;
      };
      assert.deepEqual(multiJson, {
        columns: ["first"],
        rows: [[1]],
        rowCount: 1,
        resultSets: [
          { columns: ["first"], rows: [[1]], rowCount: 1 },
          { columns: ["second", "third"], rows: [[2, 3]], rowCount: 1 },
        ],
        truncated: false,
      });
      assert.equal(
        seenQueries[0],
        "SELECT 1 AS first\nOPTION (MAXDOP 2, MAX_GRANT_PERCENT = 25);\nSELECT 2 AS second, 3 AS third\nOPTION (MAXDOP 2, MAX_GRANT_PERCENT = 25)",
      );

      const singleRes = await client.callTool({
        name: "query",
        arguments: { sql: "SELECT 42 AS id OPTION (RECOMPILE);" },
      });
      assert.equal(singleRes.isError, undefined);
      const singleJson = JSON.parse(textOf(singleRes)) as Record<string, unknown>;
      assert.deepEqual(singleJson, {
        columns: ["id"],
        rows: [[42]],
        rowCount: 1,
        truncated: false,
      });
      assert.equal(
        seenQueries[1],
        "SELECT 42 AS id\nOPTION (RECOMPILE, MAXDOP 2, MAX_GRANT_PERCENT = 25)",
      );
    } finally {
      await client.close();
      await instance.close();
    }
  });

  it("enforces live reload default-database holding and configHeld notes end-to-end", async () => {
    const openedDbs: string[] = [];
    const makeCfg = (alphaDbs: string[], rowCap = 10) =>
      parseConfig({
        schemaVersion: 1,
        environments: {
          alpha: {
            server: "alpha.example.test",
            databases: alphaDbs,
            expect: { serverName: "srv-alpha", engineEdition: 3 },
            auth: { type: "sql-login", user: { env: "RO_U" }, password: { env: "RO_P" } },
            limits: { rowCap },
          },
          beta: {
            server: "beta.example.test",
            databases: ["warehouse"],
            expect: { serverName: "srv-beta", engineEdition: 3 },
            auth: { type: "sql-login", user: { env: "RO_B" }, password: { env: "RO_BP" } },
          },
        },
      });
    let current = makeCfg(["app", "reporting", "sales"]);
    const driver = createFakeDriver((sql, opts, database) => {
      if (sql.startsWith("SELECT")) {
        openedDbs.push(database);
        opts.onColumns?.(["db"]);
        opts.onRow?.([database]);
      }
    });
    const instance = createSqlServer({
      config: current,
      configSource: () => current,
      allowedEnvironments: ["alpha"],
      driver,
      resolveAuth: async () => ({
        type: "default",
        options: { userName: "u", password: ["syn", "pass"].join("-") },
      }),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "reload-test", version: "1.0.0" });
    await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const textOf = (res: Awaited<ReturnType<Client["callTool"]>>): string =>
        (res.content as Array<{ text: string }>)[0]?.text ?? "";

      current = makeCfg(["reporting", "app"]);
      const removed = await client.callTool({
        name: "query",
        arguments: { environment: "alpha", database: "sales", sql: "SELECT 1" },
      });
      assert.equal(removed.isError, true);
      const errBody = removed.structuredContent as {
        code: string;
        configHeld: { widening: string[]; next: string };
      };
      assert.equal(errBody.code, "database-not-allowed");
      assert.deepEqual(errBody.configHeld.widening, ["/environments/alpha/databases"]);
      assert.match(
        errBody.configHeld.next,
        /in environment alpha the removal from databases is in force and from the next server start \(an \/mcp reconnect\) a call that names no database runs in reporting/,
      );

      const unnamed = await client.callTool({
        name: "query",
        arguments: { environment: "alpha", sql: "SELECT 1" },
      });
      assert.equal(unnamed.isError, undefined);
      assert.equal(openedDbs.at(-1), "app");

      current = makeCfg(["reporting", "app"], 2);
      const later = JSON.parse(
        textOf(
          await client.callTool({
            name: "query",
            arguments: { environment: "alpha", sql: "SELECT 1" },
          }),
        ),
      ) as { configHeld: { next: string } };
      assert.match(later.configHeld.next, /the removal from databases is in force/);
    } finally {
      await client.close();
      await instance.close();
    }
  });
});
