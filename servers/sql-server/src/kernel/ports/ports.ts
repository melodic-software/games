export const PORTS = Object.freeze({
  driver: Object.freeze(["open"] as const),
  secret: Object.freeze(["resolve", "describe"] as const),
  identity: Object.freeze(["authFor", "principalKey"] as const),
  clock: Object.freeze(["setTimeout", "clearTimeout", "now", "monotonic"] as const),
  config: Object.freeze(["read", "stat", "watch", "replace"] as const),
  audit: Object.freeze(["pending", "outcome"] as const),
  stats: Object.freeze(["record"] as const),
});

export const DRIVER_CONNECTION = Object.freeze([
  "runBatch",
  "cancel",
  "reset",
  "close",
  "broken",
] as const);
