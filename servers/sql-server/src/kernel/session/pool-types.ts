import type { EffectiveSettings } from "../config/defaults.ts";
import type { AuthConfig, EnvironmentBinding, ProcessLimitsConfig } from "../config/types.ts";
import { ToolInputError } from "../policy/refusals.ts";

export const LOGIN_FAILED = 18456;

export type SessionRole = "read" | "write";

export interface TimerHandle {
  unref?: () => unknown;
}

export interface PoolClock {
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle | undefined): void;
  monotonic(): number;
}

export interface RunBatchOptions {
  readonly statement?: boolean | undefined;
  readonly params?: Readonly<Record<string, unknown>> | undefined;
  readonly onColumns?: ((columns: readonly string[]) => void) | undefined;
  readonly onRow?: ((values: readonly unknown[]) => void) | undefined;
}

export interface DriverConnection {
  broken(): boolean;
  runBatch(sql: string, options?: RunBatchOptions): Promise<void>;
  cancel(): void;
  reset(): Promise<void>;
  close(): Promise<void> | void;
}

interface DriverTargetTls {
  readonly encrypt: EffectiveSettings["connection"]["encrypt"];
  readonly trustServerCertificate: boolean;
  readonly hostNameInCertificate?: string;
  readonly caFile?: string;
}

export interface DriverTarget {
  readonly server: string;
  readonly port?: number;
  readonly instanceName?: string;
  readonly database: string;
  readonly appName: string;
  readonly authentication: unknown;
  readonly tls: DriverTargetTls;
  readonly connectTimeoutMs: number;
}

export interface DriverPort {
  open(
    target: DriverTarget,
    options?: { readonly signal?: AbortSignal },
  ): Promise<DriverConnection>;
}

interface IdentityAuthOptions {
  readonly role: SessionRole;
  readonly signal?: AbortSignal | undefined;
  readonly server: string;
  readonly port: number | undefined;
}

export interface IdentityPort {
  authFor(environment: string, auth: AuthConfig, options: IdentityAuthOptions): Promise<unknown>;
  principalKey(auth: AuthConfig): string;
}

export type PoolLogFields = Readonly<Record<string, unknown>>;
export type PoolLogFn = (fields: PoolLogFields) => void;

interface LoginFailureContext {
  readonly environment: string;
  readonly role: SessionRole;
  readonly windowMs: number;
}

export type LoginFailureHook = (context: LoginFailureContext) => Promise<boolean> | boolean;

export interface PoolCheckoutRequest {
  readonly binding: EnvironmentBinding;
  readonly role: SessionRole;
  readonly settings: EffectiveSettings;
  readonly identity: IdentityPort;
  readonly auth: AuthConfig;
  readonly database: string;
  readonly appName: string;
  readonly deadline: number;
  readonly signal?: AbortSignal | undefined;
  readonly retried?: boolean | undefined;
  readonly refusalExpected?: boolean | undefined;
}

export interface PoolEntry {
  readonly connection: DriverConnection;
  readonly target: string;
  readonly openedAt: number;
  uses: number;
  idleTimer: TimerHandle | undefined;
  engineEdition?: unknown;
}

interface PoolReleaseOptions {
  readonly reusable?: boolean | undefined;
  readonly reason?: string | undefined;
}

export interface PoolLease {
  readonly connection: DriverConnection;
  readonly entry: PoolEntry;
  readonly fresh: boolean;
  release(options?: PoolReleaseOptions): Promise<void>;
}

export interface PoolState {
  readonly key: string;
  readonly environment: string;
  readonly role: SessionRole;
  readonly roles: Set<SessionRole>;
  readonly settings: EffectiveSettings;
  readonly host: string;
  open: number;
  readonly idle: PoolEntry[];
  retired: boolean;
  closing: number;
}

export type PoolGrant = { readonly entry: PoolEntry } | { readonly slot: true };

export interface PoolWaiter {
  readonly pool: PoolState;
  readonly target: string;
  readonly resolve: (grant: PoolGrant) => void;
  readonly reject: (error: unknown) => void;
  settle: (action: () => void) => void;
  timer?: TimerHandle | undefined;
  onAbort?: (() => void) | undefined;
}

export interface PoolRegistryOptions {
  readonly driver: DriverPort;
  readonly clock: PoolClock;
  readonly log?: PoolLogFn | undefined;
  readonly limits?: ProcessLimitsConfig | undefined;
  readonly onLoginFailure?: LoginFailureHook | undefined;
  readonly random?: (() => number) | undefined;
}

interface PoolStatsEntry {
  readonly open: number;
  readonly idle: number;
  readonly waiters: number;
}

export interface PoolStats {
  readonly pools: Record<string, PoolStatsEntry>;
  readonly heldPools: number;
  readonly inFlightByHost: Record<string, number>;
  readonly inFlightByEnvironment: Record<string, number>;
}

interface PoolAuthFailedRequest {
  readonly environment: string;
  readonly role: SessionRole;
  readonly auth: AuthConfig;
  readonly identity: IdentityPort;
}

export interface PoolRegistry {
  checkout(request: PoolCheckoutRequest): Promise<PoolLease>;
  retire(
    environment: string,
    role: SessionRole,
    options?: { readonly replace?: boolean },
  ): Promise<void>;
  authFailed(request: PoolAuthFailedRequest): Promise<boolean>;
  stats(): PoolStats;
  close(): Promise<void>;
}

export class CallCancelled extends Error {
  readonly cancelled = true as const;

  constructor() {
    super("the call was cancelled");
    this.name = "AbortError";
  }
}

export const poolKey = (environment: string, principal: string): string =>
  `${environment}\u0000${principal}`;

export const roleKey = (environment: string, role: SessionRole): string =>
  `${environment}\u0000${role}`;

export const hostKey = ({ server, port }: Pick<EnvironmentBinding, "server" | "port">): string =>
  `${server.toLowerCase()}:${port ?? ""}`;

export const retiredError = (environment: string): ToolInputError =>
  new ToolInputError(
    `${environment}: its connections were retired by a config change; retry the call`,
    { code: "config-invalid", environment },
  );
