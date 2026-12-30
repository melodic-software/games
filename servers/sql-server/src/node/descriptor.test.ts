import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { ConfigError } from "../core/config.ts";
import { createRedactor } from "../core/redactor.ts";
import { AuditUnavailableError, createJsonlAuditSink } from "./audit.ts";
import { createAuthResolver, loadConfigFile, resolveStateDir } from "./config-file.ts";
import { createSqlServerDescriptor, DEFAULT_ENTRY_PATH, forwardedEnvMap } from "./descriptor.ts";
import { DEFAULT_SQL_PORT, tediousConfig } from "./driver.ts";
import { parseRegistrationArgs, UsageError } from "./launch-args.ts";

describe("launch-args and descriptor", () => {
  it("parses valid launch args and rejects invalid flags or duplicate environments", () => {
    const parsed = parseRegistrationArgs([
      "--config",
      "/etc/sql-server/config.json",
      "--environment",
      "dev",
      "--environment",
      "stage",
      "--write",
      "--no-approval",
      "--state-dir",
      "/var/state/sql",
      "--project-dir",
      "/opt/work",
    ]);
    assert.deepEqual(parsed, {
      configPath: "/etc/sql-server/config.json",
      environments: ["dev", "stage"],
      write: true,
      approvalOptOut: true,
      stateDir: "/var/state/sql",
      projectDir: "/opt/work",
    });

    assert.throws(() => parseRegistrationArgs(["--environment", "dev"]), UsageError);
    assert.throws(() => parseRegistrationArgs(["--config", "/a"]), UsageError);
    assert.throws(
      () => parseRegistrationArgs(["--config", "/a", "--environment", "d", "--environment", "d"]),
      UsageError,
    );
    assert.throws(
      () => parseRegistrationArgs(["--config", "/a", "--environment", "d", "--state-dir", "rel"]),
      UsageError,
    );
    assert.throws(
      () => parseRegistrationArgs(["--config", "/a", "--environment", "d", "--bogus"]),
      UsageError,
    );
  });

  it("enforces descriptor capability attestation rules and driver TLS config", () => {
    const base = {
      configPath: "/etc/sql-server/config.json",
      environments: ["dev"],
    };
    const ro = createSqlServerDescriptor(base);
    assert.equal(ro.transport.kind, "stdio");
    if (ro.transport.kind === "stdio") {
      assert.equal(ro.transport.args[0], DEFAULT_ENTRY_PATH);
    }
    assert.equal(ro.capabilities?.requiresInteractiveApproval, false);
    assert.equal(ro.capabilities?.emitsUserInteractionMeta, true);

    const rw = createSqlServerDescriptor({ ...base, writeEnabled: true });
    assert.equal(rw.capabilities?.requiresInteractiveApproval, true);
    assert.equal(rw.capabilities?.emitsUserInteractionMeta, true);
    assert.throws(
      () =>
        createSqlServerDescriptor({
          ...base,
          writeEnabled: true,
          requiresInteractiveApproval: false,
        }),
      TypeError,
    );

    const localOptOut = createSqlServerDescriptor({
      ...base,
      writeEnabled: true,
      localWriteOnly: true,
      approvalOptOut: true,
    });
    assert.equal(localOptOut.capabilities?.requiresInteractiveApproval, false);
    assert.equal(localOptOut.capabilities?.emitsUserInteractionMeta, false);
    assert.throws(
      () =>
        createSqlServerDescriptor({
          ...base,
          writeEnabled: true,
          localWriteOnly: true,
          approvalOptOut: true,
          emitsUserInteractionMeta: true,
        }),
      TypeError,
    );
    assert.throws(() => createSqlServerDescriptor({ ...base, approvalOptOut: true }), TypeError);
    assert.deepEqual(forwardedEnvMap(["A", "B"]), {
      A: "$" + "{A}",
      B: "$" + "{B}",
    });
    assert.equal(forwardedEnvMap([]), undefined);

    const cfg = tediousConfig({
      server: "db.example.test",
      database: "app",
      appName: "test",
      connectTimeoutMs: 5_000,
      authentication: {
        type: "default",
        options: { userName: "u", password: "p" },
      },
      tls: { encrypt: "mandatory", trustServerCertificate: false },
    });
    assert.equal(cfg.options?.port, DEFAULT_SQL_PORT);
    assert.equal(cfg.options?.encrypt, true);
    assert.equal(resolveStateDir({ stateDir: "/tmp/custom-state" }), "/tmp/custom-state");
  });
});

describe("config-file, auth resolver, and owner-only audit sink", () => {
  it("refuses config files inside projectDir and resolves env/entra auth safely", async () => {
    const root = mkdtempSync(join(tmpdir(), "sql-server-cfg-"));
    try {
      const proj = join(root, "repo");
      const ext = join(root, "ext");
      mkdirSync(proj, { recursive: true });
      mkdirSync(ext, { recursive: true });
      const configBody = JSON.stringify({
        schemaVersion: 1,
        environments: {
          dev: {
            server: "db.example.test",
            databases: ["app"],
            auth: {
              type: "sql-login",
              user: { env: "U" },
              password: { env: "P" },
            },
          },
        },
      });
      const insideFile = join(proj, "config.json");
      const outsideFile = join(ext, "config.json");
      writeFileSync(insideFile, configBody);
      writeFileSync(outsideFile, configBody);

      assert.throws(() => loadConfigFile(insideFile, { projectDir: proj }), ConfigError);
      const loaded = loadConfigFile(outsideFile, { projectDir: proj });
      assert.equal(loaded.environments["dev"]?.server, "db.example.test");

      const redactor = createRedactor();
      const resolveAuth = createAuthResolver({
        env: { U: "reader", P: "s3cr3tPass!", UNEXP: "$" + "{MISSING}" },
        redactor,
        createCredential: async (clientId, tenantId) => ({
          kind: "fake-entra",
          clientId,
          tenantId,
        }),
      });
      const sqlAuth = await resolveAuth("dev", {
        type: "sql-login",
        user: { env: "U" },
        password: { env: "P" },
      });
      assert.equal(sqlAuth.type, "default");
      assert.equal(redactor.redact("leaked s3cr3tPass! here"), "leaked [redacted] here");

      await assert.rejects(
        resolveAuth("dev", {
          type: "sql-login",
          user: { env: "U" },
          password: { env: "UNEXP" },
        }),
        { code: "auth-failed", phase: "secret" },
      );

      const entra = await resolveAuth("dev", {
        type: "entra-default",
        clientId: "cid",
        tenantId: "tid",
      });
      assert.equal(entra.type, "token-credential");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("writes durable pending+outcome JSONL outside projectDir and refuses inside projectDir or symlinks", async () => {
    const root = mkdtempSync(join(tmpdir(), "sql-server-audit-"));
    try {
      const proj = join(root, "repo");
      const auditDir = join(root, "audit");
      const linkDir = join(root, "audit-link");
      mkdirSync(proj, { recursive: true });
      mkdirSync(auditDir, { recursive: true });
      mkdirSync(linkDir, { recursive: true });
      symlinkSync(auditDir, join(linkDir, "sql-server"));

      const redactor = createRedactor();
      redactor.register("SuperSecret123");
      const sink = createJsonlAuditSink({
        dir: auditDir,
        refuseInside: [proj],
        redact: (text) => redactor.redact(text),
      });
      const { id } = await sink.pending({
        callId: "c1",
        environment: "dev",
        database: "app",
        statementKind: "UPDATE",
        statementText: "UPDATE dbo.t SET p = 'SuperSecret123'",
        keepText: true,
        expectedRows: 1,
      });
      await sink.outcome({
        pendingId: id,
        outcome: "committed",
        actualRows: 1,
      });

      const sub = join(auditDir, "sql-server");
      const auditFile = join(sub, readdirSync(sub)[0] ?? "");
      const files = readFileSync(auditFile, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      assert.equal(files.length, 2);
      assert.equal(files[0]?.["type"], "pending");
      assert.equal(String(files[0]?.["statementText"]).includes("SuperSecret123"), false);
      assert.equal(files[1]?.["type"], "outcome");
      assert.equal(files[1]?.["pendingId"], id);

      if (process.platform !== "win32") {
        chmodSync(auditFile, 0o644);
        await assert.rejects(
          sink.outcome({ pendingId: id, outcome: "committed", actualRows: 1 }),
          AuditUnavailableError,
        );
      }

      const badRec = {
        callId: "c2",
        environment: "dev",
        database: "app",
        statementKind: "DELETE",
        statementText: "DELETE FROM dbo.t",
        keepText: false,
        expectedRows: 1,
      };
      await assert.rejects(
        createJsonlAuditSink({ dir: proj, refuseInside: [proj] }).pending(badRec),
        AuditUnavailableError,
      );
      await assert.rejects(
        createJsonlAuditSink({ dir: linkDir, refuseInside: [proj] }).pending(badRec),
        AuditUnavailableError,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
