import { detectLocalOs, type TargetConfig, type TargetOs } from "../config.ts";

export interface HostIdentity {
  readonly target: string;
  readonly label?: string | undefined;
  readonly transport: TargetConfig["transport"];
  readonly os: TargetOs;
}

export function hostIdentity(target: TargetConfig): HostIdentity {
  return {
    target: target.name,
    ...(target.label === undefined ? {} : { label: target.label }),
    transport: target.transport,
    os: target.os,
  };
}

/** One config file can serve both sides of WSL, so a local target set to Windows may run on Linux. */
export function withRunningOs(target: TargetConfig): TargetConfig {
  return target.transport === "local" && target.os === "windows"
    ? { ...target, os: detectLocalOs(process.platform) }
    : target;
}
