import type { ConfigMarkers, ConfigSource } from "../../kernel/session/config-generation-types.ts";

export interface FakeConfigSourceOptions {
  readonly path?: string;
  readonly mtimeMs?: number;
}

interface FakeConfigCounts {
  reads: number;
  stats: number;
  replaces: number;
}

export interface FakeConfigSource extends ConfigSource {
  readonly counts: FakeConfigCounts;
  set(value: unknown, given?: Partial<ConfigMarkers>): void;
  text(): string;
  watchers(): number;
}

const toBytes = (value: unknown): Buffer =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value), "utf8");

export function createFakeConfigSource(
  initial: unknown,
  { path = "fake-config.json", mtimeMs = 1_000 }: FakeConfigSourceOptions = {},
): FakeConfigSource {
  let bytes = toBytes(initial);
  let markers: ConfigMarkers = { mtimeMs, ctimeMs: mtimeMs, size: bytes.length };
  const listeners = new Set<() => void>();
  const counts: FakeConfigCounts = { reads: 0, stats: 0, replaces: 0 };
  const store = (next: Uint8Array, given?: Partial<ConfigMarkers>): void => {
    bytes = Buffer.from(next);
    markers =
      given === undefined
        ? { mtimeMs: markers.mtimeMs + 1_000, ctimeMs: markers.ctimeMs + 1_000, size: bytes.length }
        : { mtimeMs: markers.mtimeMs, ctimeMs: markers.ctimeMs, size: bytes.length, ...given };
  };
  return {
    path,
    counts,
    read(): Uint8Array {
      counts.reads += 1;
      return Uint8Array.from(bytes);
    },
    stat(): ConfigMarkers {
      counts.stats += 1;
      return { ...markers };
    },
    watch(onChange: () => void): () => void {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    replace(next: Uint8Array): void {
      counts.replaces += 1;
      store(next);
    },
    set: (value: unknown, given?: Partial<ConfigMarkers>): void => store(toBytes(value), given),
    text: (): string => bytes.toString("utf8"),
    watchers: (): number => listeners.size,
  };
}
