import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { type EnvironmentConfig, parseConfig, type SqlServerConfig } from "./config.ts";
import { type ConfigChange, classifyConfigDiff } from "./config-diff.ts";
import { compileAllowList, isPattern, resolvedDefault } from "./patterns.ts";
import { resolveEffectiveSettings } from "./preview-tokens.ts";
import { buildConfigHeldNote, buildDatabaseChanges, buildPendingState } from "./reload-notes.ts";
import { planReload } from "./reload-plan.ts";

const A = "/environments/alpha";
const N = (pointer: string, kind: "added" | "removed" | "changed", rule: string): ConfigChange => ({
  pointer,
  kind,
  rule,
});
const W = N;

function base(): SqlServerConfig {
  return parseConfig({
    schemaVersion: 1,
    environments: {
      alpha: {
        server: "alpha.example.test",
        databases: ["app", "reporting", "sales"],
        expect: { serverName: "alpha-srv" },
        auth: { type: "sql-login", user: { env: "RO_A" }, password: { env: "RO_AP" } },
        limits: { requestTimeoutMs: 30_000, lockTimeoutMs: 5_000, rowCap: 1_000 },
        write: {
          mode: "approve",
          maxRows: 50,
          auth: { type: "sql-login", user: { env: "RW_A" }, password: { env: "RW_AP" } },
        },
      },
      beta: {
        server: "beta.example.test",
        databases: ["warehouse"],
        expect: { serverName: "beta-srv" },
        auth: { type: "sql-login", user: { env: "RO_B" }, password: { env: "RO_BP" } },
      },
    },
  });
}

function alphaWith(overrides: Partial<EnvironmentConfig>): SqlServerConfig {
  const doc = structuredClone(base()) as unknown as {
    environments: Record<string, Record<string, unknown>>;
  };
  doc.environments["alpha"] = { ...doc.environments["alpha"], ...overrides };
  return parseConfig(doc);
}

function validate(config: SqlServerConfig): string | undefined {
  try {
    parseConfig(config);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const rulesOf = (changes: readonly ConfigChange[]): Array<[string, string]> =>
  changes.map(({ pointer, rule }) => [pointer, rule]);

const pointersOf = (changes: readonly ConfigChange[]): string[] => [
  ...new Set(changes.map(({ pointer }) => pointer)),
];

describe("classifyConfigDiff database default movement (#222 / PR #227)", () => {
  const cases: Array<
    readonly [
      string,
      SqlServerConfig,
      SqlServerConfig,
      { readonly narrowing?: readonly ConfigChange[]; readonly widening?: readonly ConfigChange[] },
    ]
  > = [
    [
      "reorder alone that moves the default is widening",
      alphaWith({ databases: ["app", "reporting"] }),
      alphaWith({ databases: ["reporting", "app"] }),
      { widening: [W(`${A}/databases`, "changed", "default-database-changed")] },
    ],
    [
      "database removed and the rest reordered so a default still listed moves: the removal narrows and the move widens",
      alphaWith({ databases: ["app", "reporting", "sales"] }),
      alphaWith({ databases: ["reporting", "app"] }),
      {
        narrowing: [N(`${A}/databases`, "changed", "database-removed")],
        widening: [W(`${A}/databases`, "changed", "default-database-changed")],
      },
    ],
    [
      "database removed and the rest reordered so a name becomes the default where a pattern led: the removal narrows and the move widens",
      alphaWith({ databases: ["shop_*", "app", "sales"] }),
      alphaWith({ databases: ["app", "shop_*"] }),
      {
        narrowing: [N(`${A}/databases`, "changed", "database-removed")],
        widening: [W(`${A}/databases`, "changed", "default-database-changed")],
      },
    ],
    [
      "database removed and the rest reordered with the default kept by defaultDatabase is narrowing",
      alphaWith({ databases: ["app", "reporting", "sales"], defaultDatabase: "app" }),
      alphaWith({ databases: ["reporting", "app"], defaultDatabase: "app" }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
    [
      "default database removed and the rest reordered is narrowing",
      alphaWith({ databases: ["app", "reporting", "sales"] }),
      alphaWith({ databases: ["sales", "reporting"] }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
    [
      "leading pattern removed so the next name becomes the default is narrowing",
      alphaWith({ databases: ["shop_*", "app", "sales"] }),
      alphaWith({ databases: ["app", "sales"] }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
    [
      "default's own name removed while a pattern still allows it, so another name becomes the default, is widening",
      alphaWith({ databases: ["app", "reporting", "ap*"] }),
      alphaWith({ databases: ["reporting", "ap*"] }),
      { widening: [W(`${A}/databases`, "changed", "default-database-changed")] },
    ],
    [
      "another name removed along with a default a pattern still allows: the removal narrows and the move widens",
      alphaWith({ databases: ["app", "reporting", "sales", "ap*"] }),
      alphaWith({ databases: ["reporting", "ap*"] }),
      {
        narrowing: [N(`${A}/databases`, "changed", "database-removed")],
        widening: [W(`${A}/databases`, "changed", "default-database-changed")],
      },
    ],
    [
      "default's own name removed while a pattern still allows it and none becomes the default is narrowing",
      alphaWith({ databases: ["app", "ap*", "reporting"] }),
      alphaWith({ databases: ["ap*", "reporting"] }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
    [
      "default's own name removed while a pattern still allows it and defaultDatabase keeps it is narrowing",
      alphaWith({ databases: ["app", "reporting", "ap*"], defaultDatabase: "app" }),
      alphaWith({ databases: ["reporting", "ap*"], defaultDatabase: "app" }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
    [
      "reorder that keeps the default is narrowing",
      alphaWith({ defaultDatabase: "app" }),
      alphaWith({ databases: ["reporting", "sales", "app"], defaultDatabase: "app" }),
      { narrowing: [N(`${A}/databases`, "changed", "database-removed")] },
    ],
  ];

  for (const [label, before, after, expected] of cases) {
    it(label, () => {
      const diff = classifyConfigDiff(before, after);
      assert.deepEqual(diff, {
        narrowing: expected.narrowing ?? [],
        widening: expected.widening ?? [],
      });
    });
  }
});

describe("planReload and configHeld notes (#222 / PR #227)", () => {
  it("applies a removal in the order in force while a reorder that moves the default waits", () => {
    for (const databases of [
      ["reporting", "app"],
      ["reporting", "extra", "app"],
    ]) {
      const next = alphaWith({ databases });
      const plan = planReload(base(), next, validate);
      assert.deepEqual(plan.config?.environments["alpha"]?.databases, ["app", "reporting"]);
      assert.deepEqual(rulesOf(plan.applied), [[`${A}/databases`, "database-removed"]]);
      assert.deepEqual(pointersOf(plan.widening), [`${A}/databases`]);
      assert.deepEqual([plan.held, plan.closed], [[], []]);
    }
  });

  it("keeps the name of a default a pattern still allows until the next start, while another removal applies", () => {
    const previous = alphaWith({ databases: ["app", "reporting", "sales", "ap*"] });
    const next = alphaWith({ databases: ["reporting", "ap*"] });
    const plan = planReload(previous, next, validate);
    assert.deepEqual(plan.config?.environments["alpha"]?.databases, ["app", "reporting", "ap*"]);
    assert.deepEqual(rulesOf(plan.applied), [[`${A}/databases`, "database-removed"]]);
    assert.deepEqual(rulesOf(plan.widening), [[`${A}/databases`, "default-database-changed"]]);
    assert.deepEqual(plan.held, []);
  });

  it("drops a defaultDatabase that names an added database while the removal applies and the addition waits", () => {
    const previous = alphaWith({ defaultDatabase: "app" });
    const next = alphaWith({ databases: ["reporting", "extra"], defaultDatabase: "extra" });
    const plan = planReload(previous, next, validate);
    assert.deepEqual(plan.config?.environments["alpha"]?.databases, ["reporting"]);
    assert.equal(plan.config?.environments["alpha"]?.defaultDatabase, undefined);
    assert.deepEqual(rulesOf(plan.applied), [
      [`${A}/databases`, "database-removed"],
      [`${A}/defaultDatabase`, "default-database-removed"],
    ]);
    assert.deepEqual(pointersOf(plan.widening), [`${A}/databases`, `${A}/defaultDatabase`]);
  });

  it("builds configHeld.next messages matching PR #227 for removal+move, reorder-only, added-db, and unserved env", () => {
    const moved = alphaWith({ databases: ["reporting", "app"] });
    const plan1 = planReload(base(), moved, validate);
    const dbs1 = buildDatabaseChanges(plan1, moved, ["alpha", "beta"]);
    const pending1 = buildPendingState(plan1, dbs1, 1000);
    const note1 = buildConfigHeldNote({
      pending: pending1,
      closed: new Map(),
      closedSince: undefined,
    });
    assert.ok(note1 !== undefined);
    assert.match(
      note1.next,
      /in environment alpha the removal from databases is in force and from the next server start \(an \/mcp reconnect\) a call that names no database runs in reporting/,
    );

    const later = alphaWith({
      databases: ["reporting", "app"],
      limits: { requestTimeoutMs: 30_000, lockTimeoutMs: 5_000, rowCap: 2 },
    });
    const planLater = planReload(plan1.config, later, validate);
    const dbsLater = buildDatabaseChanges(planLater, later, ["alpha", "beta"], pending1);
    const noteLater = buildConfigHeldNote({
      pending: buildPendingState(planLater, dbsLater, 2000),
      closed: new Map(),
      closedSince: undefined,
    });
    assert.match(noteLater?.next ?? "", /the removal from databases is in force/);

    const reordered = alphaWith({ databases: ["reporting", "app", "sales"] });
    const planReorder = planReload(base(), reordered, validate);
    const noteReorder = buildConfigHeldNote({
      pending: buildPendingState(
        planReorder,
        buildDatabaseChanges(planReorder, reordered, ["alpha"]),
        1000,
      ),
      closed: new Map(),
      closedSince: undefined,
    });
    assert.doesNotMatch(noteReorder?.next ?? "", /removal/);
    assert.match(
      noteReorder?.next ?? "",
      /in environment alpha from the next server start .* a call that names no database runs in reporting/,
    );

    const added = alphaWith({ databases: ["extra", "app"] });
    const planAdded = planReload(base(), added, validate);
    const noteAdded = buildConfigHeldNote({
      pending: buildPendingState(
        planAdded,
        buildDatabaseChanges(planAdded, added, ["alpha"]),
        1000,
      ),
      closed: new Map(),
      closedSince: undefined,
    });
    assert.match(
      noteAdded?.next ?? "",
      /in environment alpha the removal from databases is in force/,
    );
    assert.doesNotMatch(noteAdded?.next ?? "", /extra/);

    const unserved = buildConfigHeldNote({
      pending: buildPendingState(plan1, buildDatabaseChanges(plan1, moved, ["beta"]), 1000),
      closed: new Map(),
      closedSince: undefined,
    });
    assert.doesNotMatch(unserved?.next ?? "", /alpha|reporting/);
  });
});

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

const DB_LISTS = [
  ["app", "reporting", "sales"],
  ["reporting", "sales"],
  ["sales", "app", "reporting"],
  ["reporting", "app"],
  ["sales", "extra", "app"],
  ["app", "reporting", "ap*"],
  ["reporting", "ap*"],
  ["app", "ap*", "reporting"],
  ["shop_*", "app", "sales"],
  ["app", "shop_*"],
  ["app"],
  ["reporting"],
  ["extra"],
] as const;

function randomConfig(rng: () => number): SqlServerConfig {
  const databases = [...pick(rng, DB_LISTS)];
  const allowed = compileAllowList(databases);
  const defaultCandidates = [undefined, "app", "reporting", "sales", "extra"].filter(
    (name) => name === undefined || allowed(name),
  );
  const defaultDatabase = pick(rng, defaultCandidates);
  const rowCap = pick(rng, [10, 100, 1_000, 2_000]);
  const requestTimeoutMs = pick(rng, [10_000, 20_000, 30_000]);
  const lockTimeoutMs = pick(rng, [1_000, 3_000, 5_000]);
  const maxRows = pick(rng, [5, 25, 50, 100]);
  const mode = pick(rng, ["off", "approve"] as const);
  return parseConfig({
    schemaVersion: 1,
    environments: {
      alpha: {
        server: "alpha.example.test",
        databases,
        ...(defaultDatabase === undefined ? {} : { defaultDatabase }),
        expect: { serverName: "alpha-srv" },
        auth: { type: "sql-login", user: { env: "RO_A" }, password: { env: "RO_AP" } },
        limits: { rowCap, requestTimeoutMs, lockTimeoutMs },
        write: {
          mode,
          maxRows,
          auth: { type: "sql-login", user: { env: "RW_A" }, password: { env: "RW_AP" } },
        },
      },
      ...(rng() < 0.7
        ? {
            beta: {
              server: "beta.example.test",
              databases: [pick(rng, ["warehouse", "analytics"])],
              expect: { serverName: "beta-srv" },
              auth: { type: "sql-login", user: { env: "RO_B" }, password: { env: "RO_BP" } },
            },
          }
        : {}),
    },
  });
}

function defaultMoves(was: EnvironmentConfig, now: EnvironmentConfig): boolean {
  const before = resolvedDefault(was);
  const after = resolvedDefault(now);
  return (
    before !== undefined &&
    after !== undefined &&
    before !== after &&
    compileAllowList(now.databases)(before)
  );
}

const PBT_LIMIT_KEYS = ["requestTimeoutMs", "lockTimeoutMs", "rowCap"] as const;

function assertNotWiderThanCandidate(
  appliedEntry: EnvironmentConfig,
  wantedEntry: EnvironmentConfig,
  label: string,
): void {
  const widerDb = appliedEntry.databases.some(
    (item) =>
      !wantedEntry.databases.includes(item) &&
      (isPattern(item) || !compileAllowList(wantedEntry.databases)(item)),
  );
  assert.equal(widerDb, false, `${label}: in-force databases wider than candidate`);

  const appliedLimits = resolveEffectiveSettings({
    limits: appliedEntry.limits ?? {},
    connection: appliedEntry.connection ?? {},
  }).limits;
  const wantedLimits = resolveEffectiveSettings({
    limits: wantedEntry.limits ?? {},
    connection: wantedEntry.connection ?? {},
  }).limits;
  for (const key of PBT_LIMIT_KEYS) {
    assert.ok(appliedLimits[key] <= wantedLimits[key], `${label}.${key} wider than candidate`);
  }
}

function assertPlanInvariants(
  previous: SqlServerConfig,
  candidate: SqlServerConfig,
  trial: number,
): void {
  const plan = planReload(previous, candidate, validate);
  if (plan.config === undefined) {
    assert.fail(`trial ${trial}: config must stay defined`);
  }
  const appliedConfig: SqlServerConfig = plan.config;
  assert.equal(validate(appliedConfig), undefined, `trial ${trial}: in-force config must be valid`);
  if (plan.widening.length === 0 && plan.held.length === 0) {
    assert.equal(isDeepStrictEqual(appliedConfig, candidate), true);
  }
  assert.equal(classifyConfigDiff(previous, appliedConfig).widening.length, 0);

  const closedSet = new Set(plan.closed.map(({ environment }) => environment));
  for (const name of Object.keys(appliedConfig.environments)) {
    const prevEntry = previous.environments[name];
    const appliedEntry = appliedConfig.environments[name];
    if (prevEntry !== undefined && appliedEntry !== undefined) {
      assert.equal(
        defaultMoves(prevEntry, appliedEntry),
        false,
        `trial ${trial}: moved in ${name}`,
      );
    }
    const wantedEntry = candidate.environments[name];
    if (
      plan.held.length === 0 &&
      !closedSet.has(name) &&
      appliedEntry !== undefined &&
      wantedEntry !== undefined
    ) {
      assertNotWiderThanCandidate(appliedEntry, wantedEntry, `trial ${trial} ${name}`);
    }
  }
}

describe("planReload generated config-pair PBT", () => {
  it("never moves a still-allowed default database and never widens past previous or candidate", () => {
    const rng = mulberry32(0x51a1_0227);
    for (let trial = 0; trial < 250; trial += 1) {
      assertPlanInvariants(randomConfig(rng), randomConfig(rng), trial);
    }
  });
});
