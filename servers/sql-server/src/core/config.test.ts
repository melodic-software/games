import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConfigError, isLoopbackHost, parseConfig, parseConfigText } from "./config.ts";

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

function baseConfig(envOverrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    environments: {
      dev: {
        server: "db.example.test",
        databases: ["app"],
        auth: {
          type: "sql-login",
          user: { env: "DB_RO_USER" },
          password: { env: "DB_RO_PASS" },
        },
        ...envOverrides,
      },
    },
  };
}

function checkTlsCombo(host: string, rng: () => number): void {
  const loopback = isLoopbackHost(host);
  const encrypt = pick(rng, ["strict", "mandatory", "optional"] as const);
  const trustServerCertificate = rng() < 0.5;
  const local = rng() < 0.5;
  const hasExpect = rng() < 0.5;
  const candidate = baseConfig({
    server: host,
    local,
    ...(hasExpect ? { expect: { serverName: "srv-1" } } : {}),
    connection: { encrypt, trustServerCertificate },
  });
  const badRemote = !loopback && (encrypt === "optional" || trustServerCertificate || local);
  const badLocal =
    (trustServerCertificate && encrypt === "strict") ||
    (encrypt === "optional" && !local) ||
    (local && !hasExpect);
  if (badRemote || badLocal) {
    assert.throws(() => parseConfig(candidate), ConfigError);
  } else {
    assert.equal(parseConfig(candidate).environments["dev"]?.server, host);
  }
}

describe("TLS, loopback, principal, and secret config narrow-PBT", () => {
  it("enforces mandatory TLS and loopback boundaries across randomized hosts", () => {
    const rng = mulberry32(0x51a1_0003);
    const nonLoopbackHosts = [
      "db.example.test",
      "10.0.0.5",
      "192.168.1.10",
      "128.0.0.1",
      "localhost.evil.test",
      "sql-prod.database.windows.net",
      "::2",
    ];
    const loopbackHosts = [
      "localhost",
      "LOCALHOST",
      "127.0.0.1",
      "127.42.9.8",
      "::1",
      "localhost\\SQLEXPRESS",
    ];

    for (let trial = 0; trial < 120; trial += 1) {
      const host = rng() < 0.5 ? pick(rng, nonLoopbackHosts) : pick(rng, loopbackHosts);
      checkTlsCombo(host, rng);
    }
  });

  it("refuses literal passwords and connection strings at arbitrary JSON depth", () => {
    const rng = mulberry32(0x51a1_0004);
    const badLeaves: Array<() => unknown> = [
      () => ({ password: "plaintext-secret" }),
      () => ({ PASSWD: "plaintext-secret" }),
      () => ({ pwd: "plaintext-secret" }),
      () => ({ connectionString: "anything" }),
      () => ({ conn_str: "anything" }),
      () => "Server=db.example.test;Database=app;",
      () => "Data Source=db.example.test;Initial Catalog=app;",
      () => "mssql://user:pass@db.example.test/app",
      () => "jdbc:sqlserver://db.example.test;databaseName=app",
      () => "note with password=abc",
    ];

    for (let trial = 0; trial < 80; trial += 1) {
      const depth = 1 + Math.floor(rng() * 5);
      let payload: unknown = pick(rng, badLeaves)();
      for (let d = 0; d < depth; d += 1) {
        payload = rng() < 0.4 ? [payload] : { [`nested_${d}`]: payload };
      }
      const doc = { ...baseConfig(), extra: payload };
      assert.throws(() => parseConfig(doc), ConfigError);
    }
  });

  it("enforces separate write principals, impersonated-reader != dbo, and timeout bounds", () => {
    assert.throws(
      () =>
        parseConfig(
          baseConfig({
            expect: { serverName: "db" },
            write: {
              mode: "approve",
              maxRows: 10,
              auth: {
                type: "sql-login",
                user: { env: "DB_RO_USER" },
                password: { env: "DB_RW_PASS" },
              },
            },
          }),
        ),
      ConfigError,
    );
    assert.doesNotThrow(() =>
      parseConfig(
        baseConfig({
          expect: { serverName: "db" },
          write: {
            mode: "approve",
            maxRows: 10,
            auth: {
              type: "sql-login",
              user: { env: "DB_RW_USER" },
              password: { env: "DB_RW_PASS" },
            },
          },
        }),
      ),
    );
    assert.throws(
      () =>
        parseConfig(
          baseConfig({
            readMode: "impersonated-reader",
            read: { reader: "dbo" },
          }),
        ),
      ConfigError,
    );
    assert.throws(
      () =>
        parseConfig(
          baseConfig({
            limits: { requestTimeoutMs: 5_000, lockTimeoutMs: 5_000 },
          }),
        ),
      ConfigError,
    );
    assert.throws(() => parseConfigText("{not json", "test.json"), ConfigError);
  });

  it("rejects whitespace, bracketed, quoted, and unsafe impersonated-reader names", () => {
    const rng = mulberry32(0x51a1_000b);
    const badReaders = [
      "dbo",
      "DBO",
      "dbo ",
      "DBO ",
      " dbo",
      "  dbo  ",
      "\tdbo",
      "dbo\t",
      "[dbo]",
      '"dbo"',
      "'dbo'",
      "app_reader ",
      " app_reader",
      "app_reader; DROP TABLE x",
      "app_[reader]",
      "app_reader\n",
    ];
    for (const reader of badReaders) {
      assert.throws(
        () => parseConfig(baseConfig({ readMode: "impersonated-reader", read: { reader } })),
        ConfigError,
        `must refuse reader: ${JSON.stringify(reader)}`,
      );
    }
    const ws = [" ", "\t", "\u00a0"];
    for (let trial = 0; trial < 30; trial += 1) {
      const pad = pick(rng, ws);
      const variant = rng() < 0.5 ? `dbo${pad}` : `${pad}dbo`;
      assert.throws(
        () =>
          parseConfig(baseConfig({ readMode: "impersonated-reader", read: { reader: variant } })),
        ConfigError,
      );
    }
    assert.doesNotThrow(() =>
      parseConfig(baseConfig({ readMode: "impersonated-reader", read: { reader: "app_reader" } })),
    );
  });

  it("validates inherited defaults.write.mode and defaults.write.limits semantics", () => {
    const rwAuth = {
      type: "sql-login",
      user: { env: "DB_RW_USER" },
      password: { env: "DB_RW_PASS" },
    };
    assert.throws(
      () =>
        parseConfig({
          ...baseConfig({ write: { auth: rwAuth } }),
          defaults: { write: { mode: "approve", maxRows: 5 } },
        }),
      ConfigError,
    );
    assert.throws(
      () =>
        parseConfig({
          ...baseConfig({
            server: "127.0.0.1",
            local: true,
            expect: { engineEdition: 3 },
            write: { auth: rwAuth },
          }),
          defaults: { write: { mode: "approve", maxRows: 5 } },
        }),
      ConfigError,
    );
    assert.throws(
      () =>
        parseConfig({
          ...baseConfig({
            expect: { serverName: "srv-1" },
            write: { auth: rwAuth },
          }),
          defaults: {
            write: {
              mode: "approve",
              limits: { requestTimeoutMs: 5_000, lockTimeoutMs: 5_000 },
            },
          },
        }),
      ConfigError,
    );
    assert.doesNotThrow(() =>
      parseConfig({
        ...baseConfig({
          expect: { serverName: "srv-1" },
          write: { auth: rwAuth },
        }),
        defaults: { write: { mode: "approve", maxRows: 5 } },
      }),
    );
  });
});
