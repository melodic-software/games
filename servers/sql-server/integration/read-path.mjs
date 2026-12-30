#!/usr/bin/env node
/**
 * Live SQL Server integration test for @melodic-software/sql-server-mcp.
 * Runs against local Docker SQL Server (or --azure-server <host>); skips cleanly without Docker.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { DEFAULT_ENTRY_PATH } from "../dist/node/descriptor.js";
import { DEFAULT_SQL_PORT } from "../dist/node/driver.js";

const IMAGE = "mcr.microsoft.com/mssql/server:2022-latest";
const out = (line) => process.stderr.write(`${line}\n`);
const newPass = () => `Aa1!${randomBytes(12).toString("base64url")}`;

function dockerAvailable() {
  const res = spawnSync("docker", ["info"], {
    stdio: "ignore",
    timeout: 5_000,
  });
  return res.status === 0;
}

function runCmd(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: "utf8", timeout: 60_000 });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

async function execAdmin(tedious, config, sql) {
  return new Promise((resolve, reject) => {
    const conn = new tedious.Connection(config);
    conn.connect((err) => {
      if (err) {
        reject(err);
        return;
      }
      let firstValue;
      const req = new tedious.Request(sql, (reqErr) => {
        conn.close();
        if (reqErr) {
          reject(reqErr);
        } else {
          resolve(firstValue);
        }
      });
      req.on("row", (columns) => {
        if (firstValue === undefined && columns[0] !== undefined) {
          firstValue = columns[0].value;
        }
      });
      conn.execSqlBatch(req);
    });
  });
}

async function waitForSql(tedious, config, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      await execAdmin(tedious, config, "SELECT 1;");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1_500));
    }
  }
  throw new Error("SQL Server did not become ready in time");
}

async function connectMcp(args, env) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [DEFAULT_ENTRY_PATH, ...args],
    env: { ...process.env, ...env },
  });
  const client = new Client({ name: "sql-integration", version: "1.0.0" });
  await client.connect(transport);
  return {
    client,
    async close() {
      await client.close();
    },
  };
}

async function runSuite({ server, port, saPassword, workDir }) {
  const tedious = await import("tedious");
  const adminCfg = {
    server,
    authentication: {
      type: "default",
      options: { userName: "sa", password: saPassword },
    },
    options: {
      port,
      encrypt: true,
      trustServerCertificate: true,
      connectTimeout: 10_000,
    },
  };
  await waitForSql(tedious, adminCfg);
  const serverName = String(await execAdmin(tedious, adminCfg, "SELECT @@SERVERNAME;"));
  assert.ok(serverName.length > 0, "expected non-empty @@SERVERNAME");

  const roPass = newPass();
  const rwPass = newPass();
  await execAdmin(
    tedious,
    adminCfg,
    `CREATE DATABASE [app];
     CREATE LOGIN [mcp_ro] WITH PASSWORD = N'${roPass}', CHECK_POLICY = OFF;
     CREATE LOGIN [mcp_rw] WITH PASSWORD = N'${rwPass}', CHECK_POLICY = OFF;`,
  );
  const appCfg = {
    ...adminCfg,
    options: { ...adminCfg.options, database: "app" },
  };
  await execAdmin(
    tedious,
    appCfg,
    `CREATE USER [mcp_ro] FOR LOGIN [mcp_ro];
     ALTER ROLE db_datareader ADD MEMBER [mcp_ro];
     CREATE USER [mcp_rw] FOR LOGIN [mcp_rw];
     ALTER ROLE db_datareader ADD MEMBER [mcp_rw];
     ALTER ROLE db_datawriter ADD MEMBER [mcp_rw];
     CREATE TABLE dbo.items (id int PRIMARY KEY, label nvarchar(50) NOT NULL);
     INSERT INTO dbo.items (id, label) VALUES (1, N'a'), (2, N'b'), (3, N'c');`,
  );

  const auditDir = join(workDir, "audit");
  const projDir = join(workDir, "repo");
  mkdirSync(auditDir, { recursive: true });
  mkdirSync(projDir, { recursive: true });

  const cfgPath = join(workDir, "config.json");
  const writeCfg = (overrides = {}) =>
    writeFileSync(
      cfgPath,
      JSON.stringify({
        schemaVersion: 1,
        audit: { dir: auditDir },
        environments: {
          local: {
            server,
            port,
            local: true,
            databases: ["app"],
            expect: { serverName, engineEdition: 3 },
            connection: { encrypt: "mandatory", trustServerCertificate: true },
            limits: { rowCap: 2, requestTimeoutMs: 5_000 },
            auth: {
              type: "sql-login",
              user: { env: "RO_U" },
              password: { env: "RO_P" },
            },
            write: {
              mode: "approve",
              maxRows: 5,
              auth: {
                type: "sql-login",
                user: { env: "RW_U" },
                password: { env: "RW_P" },
              },
            },
            ...overrides,
          },
        },
      }),
    );

  writeCfg();
  const envVars = {
    RO_U: "mcp_ro",
    RO_P: roPass,
    RW_U: "mcp_rw",
    RW_P: rwPass,
  };
  const session = await connectMcp(
    ["--config", cfgPath, "--environment", "local", "--write", "--project-dir", projDir],
    envVars,
  );
  try {
    // 1. Read-only principal succeeds on discovery + query (rowCap enforced) and DB engine rejects DML (ADR 0007)
    const envRes = await session.client.callTool({
      name: "describe_environments",
      arguments: {},
    });
    assert.equal(envRes.isError, undefined);
    const qRes = await session.client.callTool({
      name: "query",
      arguments: { sql: "SELECT id, label FROM dbo.items ORDER BY id" },
    });
    const qData = JSON.parse(qRes.content[0].text);
    assert.equal(qData.rowCount, 2);
    assert.equal(qData.truncated, true);

    const dmlOnRo = await session.client.callTool({
      name: "query",
      arguments: { sql: "DELETE FROM dbo.items WHERE id = 1" },
    });
    assert.equal(dmlOnRo.isError, true);

    // 2. Counted write commits when ROWCOUNT_BIG() matches, rolls back on mismatch, audits pending+outcome
    const wOk = await session.client.callTool({
      name: "write",
      arguments: {
        sql: "UPDATE dbo.items SET label = N'updated' WHERE id = 1",
        expectedRows: 1,
      },
    });
    assert.equal(wOk.isError, undefined);
    const writeMismatch = await session.client.callTool({
      name: "write",
      arguments: {
        sql: "UPDATE dbo.items SET label = N'bad' WHERE id = 1",
        expectedRows: 2,
      },
    });
    assert.equal(writeMismatch.isError, true);
    assert.equal(writeMismatch.structuredContent?.code, "rolled-back-count-mismatch");

    const auditFiles = readdirSync(join(auditDir, "sql-server"));
    assert.ok(auditFiles.length >= 1);
    const lines = readFileSync(join(auditDir, "sql-server", auditFiles[0]), "utf8")
      .trim()
      .split("\n");
    assert.ok(lines.length >= 4);
  } finally {
    await session.close();
  }

  writeCfg({
    connection: { encrypt: "mandatory", trustServerCertificate: false },
  });
  const tlsSession = await connectMcp(
    ["--config", cfgPath, "--environment", "local", "--project-dir", projDir],
    envVars,
  );
  try {
    const tlsRes = await tlsSession.client.callTool({
      name: "query",
      arguments: { sql: "SELECT 1" },
    });
    assert.equal(tlsRes.isError, true);
    assert.equal(tlsRes.structuredContent?.code, "tls");
  } finally {
    await tlsSession.close();
  }

  writeCfg({ expect: { serverName: "wrong-server-name" } });
  const expectSession = await connectMcp(
    ["--config", cfgPath, "--environment", "local", "--project-dir", projDir],
    envVars,
  );
  try {
    const expRes = await expectSession.client.callTool({
      name: "query",
      arguments: { sql: "SELECT 1" },
    });
    assert.equal(expRes.isError, true);
    assert.equal(expRes.structuredContent?.code, "refused-identity");
  } finally {
    await expectSession.close();
  }
}

async function main() {
  if (!dockerAvailable()) {
    out("SKIP: docker not available");
    return;
  }
  const workDir = mkdtempSync(join(tmpdir(), "sql-server-int-"));
  const saPassword = newPass();
  const container = runCmd("docker", [
    "run",
    "-d",
    "--rm",
    "-e",
    "ACCEPT_EULA=Y",
    "-e",
    `MSSQL_SA_PASSWORD=${saPassword}`,
    "-p",
    `127.0.0.1:0:${DEFAULT_SQL_PORT}`,
    IMAGE,
  ]);
  try {
    const mapped = runCmd("docker", ["port", container, `${DEFAULT_SQL_PORT}/tcp`]);
    const port = Number(mapped.split("\n")[0]?.split(":").at(-1));
    await runSuite({ server: "127.0.0.1", port, saPassword, workDir });
    out("PASS: sql-server integration suite");
  } finally {
    spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
    rmSync(workDir, { recursive: true, force: true });
  }
}

await main();
