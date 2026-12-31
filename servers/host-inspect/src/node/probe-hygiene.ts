import type { TargetConfig } from "../core/config-types.ts";
import { parsePosixHygiene } from "../core/hygiene-parse-posix.ts";
import {
  type HostHygieneResult,
  normalizeSystemdUnitTypes,
  offlineHygiene,
  type SystemdUnitType,
  sanitizeTaskAuthor,
} from "../core/hygiene-types.ts";
import { withRunningOs } from "./config-loader.ts";
import { type ExecPort, execFailed, formatExecError, nodeExecPort } from "./exec.ts";
import { probeLocalPosixHygiene } from "./probe-hygiene-local.ts";
import { buildPosixHygieneCommand } from "./probe-hygiene-posix.ts";
import { probeWindowsHygiene } from "./probe-hygiene-windows.ts";
import { runRemotePosixProbe } from "./remote-exec.ts";

export interface ProbeHygieneOptions {
  readonly exec?: ExecPort | undefined;
  readonly taskAuthor?: string | undefined;
  readonly includeHealthyTasks?: boolean | undefined;
  readonly systemdUnitTypes?: readonly SystemdUnitType[] | undefined;
}

export async function probeHostHygiene(
  configured: TargetConfig,
  options: ProbeHygieneOptions = {},
): Promise<HostHygieneResult> {
  const target = withRunningOs(configured);
  const exec = options.exec ?? nodeExecPort;
  const startedAt = Date.now();

  try {
    const taskAuthor = sanitizeTaskAuthor(options.taskAuthor);
    const includeHealthyTasks = options.includeHealthyTasks ?? false;
    const systemdUnitTypes = normalizeSystemdUnitTypes(options.systemdUnitTypes);

    if (target.transport === "wsl-interop" || target.os === "windows") {
      return await probeWindowsHygiene(
        target,
        exec,
        { taskAuthor, includeHealthyTasks },
        startedAt,
      );
    }

    if (target.transport === "local") {
      return await probeLocalPosixHygiene(target, exec, systemdUnitTypes, startedAt);
    }

    const res = await runRemotePosixProbe(
      exec,
      target,
      buildPosixHygieneCommand(target, { systemdUnitTypes }),
    );
    const durationMs = Date.now() - startedAt;
    if (execFailed(res)) {
      return offlineHygiene(target, durationMs, formatExecError(res));
    }
    return parsePosixHygiene(target, res.stdout, systemdUnitTypes, durationMs);
  } catch (error) {
    return offlineHygiene(
      target,
      Date.now() - startedAt,
      `Failed to inspect host hygiene: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
