import { randomBytes } from "node:crypto";
import {
  existsSync,
  type FSWatcher,
  readFileSync,
  realpathSync,
  statSync,
  watch as watchDirectory,
} from "node:fs";
import { basename, dirname, join } from "node:path";

import { ConfigError, createConfigParser, parseConfigText } from "../../kernel/config/model.ts";
import type { SqlServerConfig } from "../../kernel/config/types.ts";
import type { ConfigMarkers, ConfigSource } from "../../kernel/session/config-generation-types.ts";
import {
  errorDetail,
  projectDirOf,
  projectInsideRoots,
  RELOAD_STATE_FILE,
  replaceFile,
  resolveConfig,
  resolveProjectRoot,
  resolveStateDir,
  writeReloadState,
} from "./file-paths.ts";

export {
  projectDirOf,
  projectInsideRoots,
  RELOAD_STATE_FILE,
  replaceFile,
  resolveProjectRoot,
  resolveStateDir,
  writeReloadState,
};

export interface FileConfigOptions {
  readonly projectDir?: string | undefined;
}

const parseConfig = createConfigParser(
  JSON.parse(readFileSync(new URL(import.meta.resolve("#schemas/config.v1.schema.json")), "utf8")),
);

const WATCH_DEBOUNCE_MS = 100;
const WATCH_POLL_MS = 2_000;

export const parseConfigBytes = (
  bytes: string | Uint8Array | ArrayBufferView,
  source: string,
): SqlServerConfig => {
  const text =
    typeof bytes === "string"
      ? bytes
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");
  return parseConfig(parseConfigText(text, source));
};

function readConfigBytes(configPath: unknown, projectDir: string): Buffer {
  const file = resolveConfig(configPath, projectDir);
  try {
    return readFileSync(file);
  } catch (error: unknown) {
    throw new ConfigError(`cannot read --config ${String(configPath)}: ${errorDetail(error)}`);
  }
}

export const loadConfig = (
  configPath: unknown,
  { projectDir = projectDirOf() }: FileConfigOptions = {},
): SqlServerConfig =>
  parseConfigBytes(readConfigBytes(configPath, projectDir), `--config ${String(configPath)}`);

function readMarkers(path: string): ConfigMarkers {
  const stat = statSync(path);
  return { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size };
}

function startDirectoryWatcher(configPath: string, changed: () => void): FSWatcher | undefined {
  try {
    const file = realpathSync.native(configPath);
    const names = new Set([basename(file), basename(configPath)]);
    const dir = dirname(file);
    const watcher = watchDirectory(dir, { persistent: false }, (_event, name) => {
      if (!existsSync(dir)) {
        watcher.close();
        changed();
        return;
      }
      if (name === null || names.has(String(name))) {
        changed();
      }
    });
    watcher.on("error", () => watcher.close());
    return watcher;
  } catch {
    return undefined;
  }
}

export function createFileConfigSource(
  configPath: string,
  { projectDir = projectDirOf() }: FileConfigOptions = {},
): ConfigSource {
  return {
    path: configPath,
    read: (): Buffer => readConfigBytes(configPath, projectDir),
    stat: (): ConfigMarkers => readMarkers(configPath),
    watch(onChange: () => void): () => void {
      let debounce: ReturnType<typeof setTimeout> | undefined;
      let last: string | undefined;
      const changed = (): void => {
        clearTimeout(debounce);
        debounce = setTimeout(onChange, WATCH_DEBOUNCE_MS);
        debounce.unref?.();
      };
      const watcher = startDirectoryWatcher(configPath, changed);
      const poll = setInterval(() => {
        let now: string;
        try {
          now = JSON.stringify(readMarkers(configPath));
        } catch {
          now = "missing";
        }
        if (last !== undefined && now !== last) {
          changed();
        }
        last = now;
      }, WATCH_POLL_MS);
      poll.unref?.();
      return () => {
        clearTimeout(debounce);
        clearInterval(poll);
        watcher?.close();
      };
    },
    replace(bytes: Uint8Array): void {
      const file = resolveConfig(configPath, projectDir);
      const temp = join(dirname(file), `.${basename(file)}.${randomBytes(6).toString("hex")}.tmp`);
      replaceFile(file, temp, bytes, statSync(file).mode & 0o777);
    },
  };
}
