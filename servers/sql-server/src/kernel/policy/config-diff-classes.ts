import {
  PREVIEW_TOKEN_LIFETIME_MS,
  SCRIPT_BATCH_TIMEOUT_MS,
  SCRIPT_LOCK_TIMEOUT_MS,
  SCRIPT_MAX_BYTES,
  SCRIPT_TOTAL_MS,
} from "../config/defaults.ts";
import {
  AUTH,
  BY_DEFAULT,
  block,
  type DiffRule,
  databases,
  defaultDatabase,
  ENDPOINT,
  LEAVES,
  LIMIT_KEYS,
  limit,
  NARROWING,
  READ_MODE,
  WIDENING,
  WRITE_LIMIT_KEYS,
  widening,
  writeLimit,
} from "./config-diff-rules.ts";
import {
  acceptedClients,
  allowedProjectRoots,
  ENCRYPT_RULE,
  inherited,
  keepText,
  local,
  lowerNarrows,
  READ_VALIDATE,
  scriptsMode,
  trustServerCertificate,
  writeMode,
} from "./config-diff-settings.ts";

export type KeyClassRow = typeof LEAVES | DiffRule;

const OTHER_LIMIT_KEYS = [
  "deadlockPriority",
  "maxDop",
  "maxGrantPercent",
  "maxQueue",
  "maxInFlight",
  "maxResultChars",
];

const CONNECTION_KEYS = [
  "encrypt",
  "hostNameInCertificate",
  "caFile",
  "connectTimeoutMs",
  "appName",
  "poolMax",
  "idleTimeoutMs",
  "maxLifetimeMs",
];

const SECRET_REF_KEYS = [
  "env",
  "command",
  "timeoutMs",
  "maxStdoutBytes",
  "allowedEnv",
  "cacheLastKnownGood",
  "maxAgeMs",
];

const limitRows = (prefix: string): Record<string, KeyClassRow> => ({
  ...Object.fromEntries(LIMIT_KEYS.map((key) => [`${prefix}/${key}`, limit(key)])),
  ...Object.fromEntries(OTHER_LIMIT_KEYS.map((key) => [`${prefix}/${key}`, BY_DEFAULT])),
});

const authRows = (prefix: string): Record<string, KeyClassRow> =>
  Object.fromEntries(
    [
      "",
      "/type",
      "/clientId",
      "/tenantId",
      ...["user", "password"].flatMap((field) => [
        `/${field}`,
        ...SECRET_REF_KEYS.map((key) => `/${field}/${key}`),
      ]),
    ].map((suffix) => [`${prefix}${suffix}`, AUTH]),
  );

const blockRows = (prefix: string, keys: readonly string[]): Record<string, KeyClassRow> => ({
  [prefix]: LEAVES,
  ...Object.fromEntries(keys.map((key) => [`${prefix}/${key}`, BY_DEFAULT])),
});

const connectionRows = (prefix: string): Record<string, KeyClassRow> => ({
  ...blockRows(prefix, CONNECTION_KEYS),
  [`${prefix}/trustServerCertificate`]: trustServerCertificate,
  [`${prefix}/encrypt`]: ENCRYPT_RULE,
});

const retryRows = (prefix: string): Record<string, KeyClassRow> =>
  blockRows(prefix, ["maxRetries", "baseDelayMs", "maxDelayMs"]);

const breakerRows = (prefix: string): Record<string, KeyClassRow> =>
  blockRows(prefix, ["enabled", "failureThreshold", "breakMs", "maxBreakMs"]);

const tierRows = (prefix: string): Record<string, KeyClassRow> => ({
  [`${prefix}/write/maxRows`]: inherited(lowerNarrows(Number.POSITIVE_INFINITY, "max-rows")),
  [`${prefix}/write/confirmAbove`]: inherited(
    lowerNarrows(Number.POSITIVE_INFINITY, "confirm-above"),
  ),
  [`${prefix}/write/limits`]: LEAVES,
  ...Object.fromEntries(
    WRITE_LIMIT_KEYS.map((key) => [`${prefix}/write/limits/${key}`, writeLimit(key)]),
  ),
  [`${prefix}/acceptedClients`]: inherited(acceptedClients),
  [`${prefix}/audit`]: LEAVES,
  [`${prefix}/audit/keepText`]: inherited(keepText),
  [`${prefix}/audit/scripts`]: LEAVES,
  [`${prefix}/audit/scripts/keepText`]: inherited(keepText),
  [`${prefix}/scripts`]: LEAVES,
  [`${prefix}/scripts/maxBytes`]: inherited(lowerNarrows(SCRIPT_MAX_BYTES, "script-max-bytes")),
  [`${prefix}/scripts/limits`]: LEAVES,
  [`${prefix}/scripts/limits/batchTimeoutMs`]: inherited(
    lowerNarrows(SCRIPT_BATCH_TIMEOUT_MS, "script-batch-timeout"),
  ),
  [`${prefix}/scripts/limits/totalMs`]: inherited(lowerNarrows(SCRIPT_TOTAL_MS, "script-total")),
  [`${prefix}/scripts/limits/lockTimeoutMs`]: inherited(
    lowerNarrows(SCRIPT_LOCK_TIMEOUT_MS, "script-lock-timeout"),
  ),
});

export const TRIED_ALONE: ReadonlySet<string> = new Set([
  "limit-raised",
  "write-limit-raised",
  "max-rows-raised",
  "confirm-above-raised",
  "accepted-clients-added",
  "accepted-clients-removed",
  "audit-text-changed",
  ...["script-max-bytes", "script-batch-timeout", "script-total", "script-lock-timeout"].map(
    (name) => `${name}-raised`,
  ),
]);

export const ENVIRONMENT = "/environments/*";

export const CONFIG_KEY_CLASSES: Readonly<Record<string, KeyClassRow>> = Object.freeze({
  "/$schema": BY_DEFAULT,
  "/schemaVersion": BY_DEFAULT,
  "/defaults": LEAVES,
  ...limitRows("/defaults"),
  "/defaults/limits": LEAVES,
  ...limitRows("/defaults/limits"),
  "/defaults/readMode": READ_MODE,
  "/defaults/read": LEAVES,
  "/defaults/read/validate": READ_VALIDATE,
  "/defaults/read/reader": BY_DEFAULT,
  ...connectionRows("/defaults/connection"),
  ...retryRows("/defaults/retry"),
  ...breakerRows("/defaults/breaker"),
  "/defaults/write": LEAVES,
  ...tierRows("/defaults"),
  ...blockRows("/limits", ["maxPools", "maxInFlightPerHost"]),
  "/audit": block([WIDENING, "audit-added"], [WIDENING, "audit-removed"]),
  "/audit/dir": widening("audit-moved"),
  "/audit/beforeImageRetentionDays": BY_DEFAULT,
  "/stats": BY_DEFAULT,
  "/stats/dir": BY_DEFAULT,
  "/allowedProjectRoots": allowedProjectRoots,
  "/environments": LEAVES,
  [ENVIRONMENT]: block([WIDENING, "environment-added"], [NARROWING, "environment-removed"]),
  [`${ENVIRONMENT}/server`]: ENDPOINT,
  [`${ENVIRONMENT}/port`]: ENDPOINT,
  [`${ENVIRONMENT}/databases`]: databases,
  [`${ENVIRONMENT}/defaultDatabase`]: defaultDatabase,
  [`${ENVIRONMENT}/readMode`]: READ_MODE,
  [`${ENVIRONMENT}/allowedProjectRoots`]: allowedProjectRoots,
  [`${ENVIRONMENT}/local`]: local,
  [`${ENVIRONMENT}/read`]: LEAVES,
  [`${ENVIRONMENT}/read/validate`]: READ_VALIDATE,
  [`${ENVIRONMENT}/read/reader`]: BY_DEFAULT,
  [`${ENVIRONMENT}/expect`]: block([NARROWING, "expect-added"], [WIDENING, "expect-removed"]),
  [`${ENVIRONMENT}/expect/serverName`]: BY_DEFAULT,
  [`${ENVIRONMENT}/expect/engineEdition`]: BY_DEFAULT,
  ...connectionRows(`${ENVIRONMENT}/connection`),
  ...authRows(`${ENVIRONMENT}/auth`),
  [`${ENVIRONMENT}/limits`]: LEAVES,
  ...limitRows(`${ENVIRONMENT}/limits`),
  ...retryRows(`${ENVIRONMENT}/retry`),
  ...breakerRows(`${ENVIRONMENT}/breaker`),
  [`${ENVIRONMENT}/write`]: block(
    [WIDENING, "write-block-added"],
    [NARROWING, "write-block-removed"],
  ),
  ...authRows(`${ENVIRONMENT}/write/auth`),
  [`${ENVIRONMENT}/write/mode`]: writeMode,
  [`${ENVIRONMENT}/write/previewTokenLifetimeMs`]: lowerNarrows(
    PREVIEW_TOKEN_LIFETIME_MS,
    "token-lifetime",
  ),
  ...tierRows(ENVIRONMENT),
  [`${ENVIRONMENT}/scripts/mode`]: scriptsMode,
});
