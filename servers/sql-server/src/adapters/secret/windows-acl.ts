import { execFile as nodeExecFile } from "node:child_process";
import path from "node:path";

import { system32Path } from "../../kernel/session/path-guard.ts";

const SYSTEM_SID = "S-1-5-18";
const SID = /^S-1-\d+(?:-\d+)+$/;
const SDDL = /^O:(S-1-\d+(?:-\d+)+|[A-Z]{2})D:((?:P|AI|AR)*)((?:\([^()]*\))*)$/;
const TARGET_VARIABLE = "SQL_SERVER_ACL_TARGET";

export const NUMERIC_SIDS =
  "$sddl = [regex]::Replace($sddl, '(?<=^O:|;)[A-Z]{2}(?=D:|\\))', [System.Text.RegularExpressions.MatchEvaluator] { param($m) [System.Security.Principal.SecurityIdentifier]::new($m.Value).Value })";

const INSPECT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `$target = $env:${TARGET_VARIABLE}`,
  "if ([System.IO.Directory]::Exists($target)) { $security = [System.IO.Directory]::GetAccessControl($target) } else { $security = [System.IO.File]::GetAccessControl($target) }",
  "$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
  "$sddl = $security.GetSecurityDescriptorSddlForm('Access, Owner')",
  NUMERIC_SIDS,
  "[Console]::Out.Write('user=' + $user + [char]10 + 'sddl=' + $sddl + [char]10)",
].join("; ");

export interface ParsedVerifyOutput {
  readonly userSid: string;
  readonly sddl: string;
}

type WindowsAclExecFile = (
  file: string,
  args: readonly string[],
  options: {
    readonly windowsHide: boolean;
    readonly timeout: number;
    readonly env: NodeJS.ProcessEnv;
    readonly encoding: "utf8";
  },
  callback: (error: (Error & { readonly code?: unknown }) | null, stdout: string) => void,
) => unknown;

export interface WindowsAclOptions {
  readonly execFile?: WindowsAclExecFile;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
}

export interface WindowsAcl {
  currentUserSid(): Promise<string>;
  protectDirectory(dir: string): Promise<void>;
  protectFile(file: string): Promise<void>;
  verify(target: string): Promise<boolean>;
}

interface ParsedSddl {
  readonly owner: string;
  readonly flags: string;
  readonly aces: string[][];
}

const normalize = (sid: string): string => (sid === "SY" ? SYSTEM_SID : sid);

function parseSddl(sddl: unknown): ParsedSddl | undefined {
  const match = typeof sddl === "string" ? SDDL.exec(sddl) : null;
  if (match === null) {
    return undefined;
  }
  const [, owner = "", flags = "", aces = ""] = match;
  return {
    owner: normalize(owner),
    flags,
    aces: [...aces.matchAll(/\(([^()]*)\)/g)].map(([, ace = ""]) => ace.split(";")),
  };
}

export function checkSddl(sddl: unknown, userSid: unknown): boolean {
  if (typeof userSid !== "string" || !SID.test(userSid)) {
    return false;
  }
  const parsed = parseSddl(sddl);
  if (parsed === undefined || parsed.owner !== userSid) {
    return false;
  }
  const flagTokens: string[] = parsed.flags.match(/AI|AR|P/g) ?? [];
  if (!flagTokens.includes("P")) {
    return false;
  }
  return parsed.aces.every((fields) => {
    if (fields.length !== 6) {
      return false;
    }
    const [type, aceFlags = "", , , , trustee = ""] = fields;
    if (type !== "A" || aceFlags.length % 2 !== 0) {
      return false;
    }
    const aceFlagTokens: string[] = aceFlags.match(/../g) ?? [];
    if (aceFlagTokens.includes("ID")) {
      return false;
    }
    const sid = normalize(trustee);
    return sid === userSid || sid === SYSTEM_SID;
  });
}

export function parseVerifyOutput(text: unknown): ParsedVerifyOutput | undefined {
  if (typeof text !== "string") {
    return undefined;
  }
  const lines = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const [first, second] = lines;
  if (
    lines.length !== 2 ||
    first === undefined ||
    second === undefined ||
    !first.startsWith("user=") ||
    !second.startsWith("sddl=")
  ) {
    return undefined;
  }
  const userSid = first.slice("user=".length);
  const sddl = second.slice("sddl=".length);
  if (!SID.test(userSid) || sddl === "") {
    return undefined;
  }
  return { userSid, sddl };
}

export function createWindowsAcl({
  execFile = nodeExecFile,
  env = process.env,
  timeoutMs,
}: WindowsAclOptions = {}): WindowsAcl {
  if (typeof timeoutMs !== "number" || timeoutMs <= 0) {
    throw new TypeError("createWindowsAcl needs timeoutMs, a positive number");
  }
  const system32 = system32Path(env);
  if (system32 === undefined) {
    throw new TypeError("createWindowsAcl needs SystemRoot, an absolute path, in env");
  }
  const icacls = path.win32.join(system32, "icacls.exe");
  const whoami = path.win32.join(system32, "whoami.exe");
  const powershell = path.win32.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");
  const shellEnv: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => name.toUpperCase() !== "PSMODULEPATH"),
  );

  const exec = (
    file: string,
    args: readonly string[],
    childEnv: NodeJS.ProcessEnv = { ...env },
  ): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      execFile(
        file,
        args,
        { windowsHide: true, timeout: timeoutMs, env: childEnv, encoding: "utf8" },
        (error, stdout) => {
          if (error) {
            reject(
              new Error(
                `${path.win32.basename(file)} failed with exit code ${String(error.code ?? "none")}`,
              ),
            );
          } else {
            resolve(String(stdout));
          }
        },
      );
    });

  let userSid: Promise<string> | undefined;
  function currentUserSid(): Promise<string> {
    userSid ??= exec(whoami, ["/user", "/fo", "csv", "/nh"])
      .then((stdout) => {
        const sid = /"(S-1-\d+(?:-\d+)+)"\s*$/.exec(stdout.trim())?.[1];
        if (sid === undefined) {
          throw new Error("whoami printed no user SID");
        }
        return sid;
      })
      .catch((error: unknown) => {
        userSid = undefined;
        throw error;
      });
    return userSid;
  }

  async function inspect(target: string): Promise<ParsedVerifyOutput> {
    const stdout = await exec(
      powershell,
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", INSPECT_SCRIPT],
      { ...shellEnv, [TARGET_VARIABLE]: target },
    );
    const parsed = parseVerifyOutput(stdout);
    if (parsed === undefined) {
      throw new Error("the access-control read printed an unexpected shape");
    }
    return parsed;
  }

  async function ownAndCheck(target: string, sid: string, what: string): Promise<void> {
    let { sddl } = await inspect(target);
    if (parseSddl(sddl)?.owner !== sid) {
      await exec(icacls, [target, "/setowner", `*${sid}`]);
      ({ sddl } = await inspect(target));
    }
    if (!checkSddl(sddl, sid)) {
      throw new Error(`the cache ${what} could not be made owner-only`);
    }
  }

  return {
    currentUserSid,

    async protectDirectory(dir: string): Promise<void> {
      const sid = await currentUserSid();
      await exec(icacls, [dir, "/reset"]);
      await exec(icacls, [
        dir,
        "/inheritance:r",
        "/grant:r",
        `*${sid}:(OI)(CI)F`,
        `*${SYSTEM_SID}:(OI)(CI)F`,
      ]);
      await ownAndCheck(dir, sid, "directory");
    },

    async protectFile(file: string): Promise<void> {
      const sid = await currentUserSid();
      await exec(icacls, [file, "/reset"]);
      await exec(icacls, [file, "/inheritance:r", "/grant:r", `*${sid}:F`, `*${SYSTEM_SID}:F`]);
      await ownAndCheck(file, sid, "file");
    },

    async verify(target: string): Promise<boolean> {
      try {
        const { userSid: user, sddl } = await inspect(target);
        return checkSddl(sddl, user);
      } catch {
        return false;
      }
    },
  };
}
