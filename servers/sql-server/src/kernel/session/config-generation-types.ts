import type { AuthConfig, EnvironmentBinding, SqlServerConfig } from "../config/types.ts";
import type { ConfigChange } from "../policy/config-diff-rules.ts";
import type { FenceCheck, FenceResolver, ProjectFence } from "../policy/project-fence.ts";
import type { SessionRole } from "./pool-types.ts";

export interface ConfigMarkers {
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  readonly size: number;
}

export interface ConfigSource {
  readonly path: string;
  read(): Uint8Array;
  stat(): ConfigMarkers;
  watch(onChange: () => void): () => void;
  replace(bytes: Uint8Array): void;
}

export interface ConfigLaunch {
  readonly environments: readonly string[];
  readonly write: boolean;
}

interface ConfigClock {
  now(): number;
}

interface ServedAuditSink {
  textDropped?(record: {
    readonly environment: string;
    readonly flag: string;
    readonly configFingerprint: string;
  }): Promise<void>;
}

export interface ServedEnvironmentRecord {
  readonly binding: EnvironmentBinding;
  readonly audit?: ServedAuditSink | undefined;
}

export interface RetireNotification {
  readonly environment: string;
  readonly role: SessionRole;
  readonly auth: AuthConfig;
  readonly removed: boolean;
}

export interface ClosedEnvironmentEntry {
  readonly environment: string;
  readonly reason: string;
}

export interface PendingState {
  readonly keys: string[];
  readonly held: string[];
  readonly reason?: string;
  readonly fingerprint: string;
  readonly since: string;
}

export interface InvalidState {
  readonly error: string;
  readonly fingerprint?: string;
}

export interface ReloadAnnouncement {
  readonly fingerprint: string | undefined;
  readonly pending: string[];
  narrowingHeld?: string[];
  closed?: string[];
  since?: string | undefined;
}

export interface ConfigHeldNote {
  readonly generation: number;
  readonly widening: string[];
  narrowingHeld?: string[];
  reason?: string | undefined;
  closed?: ClosedEnvironmentEntry[];
  fingerprint?: string | undefined;
  since?: string | undefined;
  next?: string;
}

export interface ConfigInvalidNote {
  readonly path: string;
  readonly error: string;
  readonly generation: number;
  readonly fingerprint?: string;
}

export interface ConfigNotes {
  pendingWidening?: string[];
  configHeld?: ConfigHeldNote;
  configInvalid?: ConfigInvalidNote;
}

export interface ApplyConfigInput {
  readonly configText: string;
  readonly expectedFingerprint: string;
  readonly inside?: FenceCheck | undefined;
}

export interface ApplyConfigResult {
  readonly written: true;
  readonly fingerprint: string;
  readonly generation: number;
  readonly narrowing: readonly ConfigChange[];
  readonly widening: readonly ConfigChange[];
  readonly narrowingHeld?: readonly ConfigChange[];
  readonly reason?: string;
  readonly closed?: ClosedEnvironmentEntry[];
  readonly pendingWidening: string[];
}

export interface ConfigHandle {
  fingerprint(): string | undefined;
  apply(input: ApplyConfigInput): ApplyConfigResult;
}

interface GenerationState<TServed extends ServedEnvironmentRecord> {
  readonly write: boolean;
  readonly environments: ReadonlyMap<string, TServed>;
  readonly closed: ReadonlyMap<string, string>;
  readonly fences: ReadonlyMap<string, ProjectFence>;
}

export interface GenerationRecord<TServed extends ServedEnvironmentRecord> {
  readonly number: number;
  readonly config: SqlServerConfig;
  readonly fingerprint: string;
  readonly state: Readonly<GenerationState<TServed>>;
}

export type GenerationSnapshot<TServed extends ServedEnvironmentRecord> =
  | Readonly<{
      readonly failure: string | undefined;
      readonly environments: ReadonlyMap<string, TServed>;
      readonly config: Readonly<ConfigHandle>;
    }>
  | Readonly<
      GenerationState<TServed> & {
        readonly config: Readonly<ConfigHandle>;
        readonly invalid?: string;
      }
    >;

export interface ConfigGenerationsOptions<TServed extends ServedEnvironmentRecord> {
  readonly source: ConfigSource;
  readonly parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig;
  readonly launch: ConfigLaunch;
  readonly serve: (
    bound: Map<string, Readonly<EnvironmentBinding>>,
    context: { readonly config: SqlServerConfig },
  ) => Map<string, TServed>;
  readonly retire: (notice: RetireNotification) => void;
  readonly clock: ConfigClock;
  readonly resolveRoot?: FenceResolver | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly publish?: ((announcement: ReloadAnnouncement | undefined) => void) | undefined;
}

export interface ConfigGenerations<TServed extends ServedEnvironmentRecord> {
  current(): GenerationSnapshot<TServed>;
  peek(): GenerationSnapshot<TServed>;
  notes(): ConfigNotes;
  generation(): number;
  close(): void;
}
