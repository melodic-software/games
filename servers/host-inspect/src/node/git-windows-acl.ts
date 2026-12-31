import { readdir } from "node:fs/promises";
import { win32 as win32Path } from "node:path";

import { UNC_OR_DEVICE_PREFIX_PATTERN } from "../core/git-policy-constants.ts";
import type { ExecPort } from "./exec.ts";
import { safeLstat } from "./git-cross-user.ts";

const ACL_COMMAND_TIMEOUT_MS = 5000;
const WINDOWS_SID_PATTERN = /\b(S-\d+(?:-\d+)+)\b/;

function resolveTrustedWindowsSystemRoot(env: NodeJS.ProcessEnv): string | undefined {
  const raw = env.SystemRoot ?? env.SYSTEMROOT ?? env.windir ?? env.WINDIR;
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    !win32Path.isAbsolute(trimmed) ||
    UNC_OR_DEVICE_PREFIX_PATTERN.test(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

export async function applyWindowsPrivateAcl(
  privDir: string,
  exec: ExecPort,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  try {
    const systemRoot = resolveTrustedWindowsSystemRoot(env);
    if (systemRoot === undefined) {
      return false;
    }
    const whoamiExe = win32Path.join(systemRoot, "System32", "whoami.exe");
    const icaclsExe = win32Path.join(systemRoot, "System32", "icacls.exe");
    const whoRes = await exec.execFile(whoamiExe, ["/user"], { timeoutMs: ACL_COMMAND_TIMEOUT_MS });
    if (whoRes.exitCode !== 0 || whoRes.timedOut || (whoRes.truncated ?? false)) {
      return false;
    }
    const sid = WINDOWS_SID_PATTERN.exec(whoRes.stdout)?.[1];
    if (sid === undefined) {
      return false;
    }
    const aclRes = await exec.execFile(
      icaclsExe,
      [privDir, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`, "*S-1-5-18:(OI)(CI)F"],
      { timeoutMs: ACL_COMMAND_TIMEOUT_MS },
    );
    if (aclRes.exitCode !== 0 || aclRes.timedOut || (aclRes.truncated ?? false)) {
      return false;
    }
    const st = await safeLstat(privDir);
    if (st === undefined || st.isSymbolicLink() || !st.isDirectory()) {
      return false;
    }
    return (await readdir(privDir)).length === 0;
  } catch {
    return false;
  }
}
