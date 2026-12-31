import { deflateRawSync } from "node:zlib";

import { DEFAULT_WSL_COMMAND, type TargetConfig } from "../core/config-types.ts";
import { type ExecPort, type ExecResult, firstNonEmptyLine } from "./exec.ts";

const DEFAULT_POWERSHELL_COMMAND = "powershell";
const DEFAULT_WSL_POWERSHELL_COMMAND = "pwsh.exe";
const FALLBACK_WSL_POWERSHELL_COMMAND = "powershell.exe";
const ENOENT_PATTERN = /\bENOENT\b/i;
const PS_SINGLE_QUOTES = /['\u2018\u2019\u201A\u201B]/g;
const MAX_UNCOMPRESSED_SSH_CMD_LEN = 6500;
const MAX_UNCOMPRESSED_ENCODED_LEN = 20_000;

export function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function quotePowerShellLiteral(value: string): string {
  return `'${value.replace(PS_SINGLE_QUOTES, "$&$&")}'`;
}

function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

function compressPowerShellExpression(script: string): string {
  const compact = script
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
  const deflated = deflateRawSync(Buffer.from(compact, "utf8"), { level: 9 }).toString("base64");
  return `& ([scriptblock]::Create([IO.StreamReader]::new([IO.Compression.DeflateStream]::new([IO.MemoryStream]::new([Convert]::FromBase64String('${deflated}')),[IO.Compression.CompressionMode]::Decompress),[Text.Encoding]::UTF8).ReadToEnd()))`;
}

function powerShellArgs(script: string): readonly string[] {
  const encoded = encodePowerShellCommand(script);
  if (encoded.length <= MAX_UNCOMPRESSED_ENCODED_LEN) {
    return ["-NoProfile", "-NonInteractive", "-InputFormat", "None", "-EncodedCommand", encoded];
  }
  return [
    "-NoProfile",
    "-NonInteractive",
    "-InputFormat",
    "None",
    "-Command",
    compressPowerShellExpression(script),
  ];
}

function powerShellCommand(script: string, command = DEFAULT_POWERSHELL_COMMAND): string {
  const encoded = encodePowerShellCommand(script);
  const direct = `${command} -NoProfile -NonInteractive -InputFormat None -EncodedCommand ${encoded}`;
  if (direct.length <= MAX_UNCOMPRESSED_SSH_CMD_LEN) {
    return direct;
  }
  return `${command} -NoProfile -NonInteractive -InputFormat None -Command "${compressPowerShellExpression(script)}"`;
}

function buildSshArgs(target: TargetConfig, remoteCommand: string): readonly string[] {
  if (target.sshHost === undefined) {
    throw new Error(`Target "${target.name}" is missing sshHost.`);
  }
  const connectTimeoutSec = Math.max(2, Math.min(15, Math.ceil(target.timeoutMs / 1000)));
  return [
    "-n",
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ControlMaster=no",
    "-o",
    "ControlPath=none",
    "-o",
    `ConnectTimeout=${connectTimeoutSec}`,
    "-o",
    "ConnectionAttempts=1",
    "--",
    target.sshHost,
    remoteCommand,
  ];
}

function withTiming(result: ExecResult, startedAt: number, timeoutMs: number): ExecResult {
  const elapsedMs = result.elapsedMs ?? Math.max(0, Date.now() - startedAt);
  const resolvedTimeoutMs = result.timeoutMs ?? timeoutMs;
  if (result.elapsedMs === elapsedMs && result.timeoutMs === resolvedTimeoutMs) {
    return result;
  }
  return { ...result, elapsedMs, timeoutMs: resolvedTimeoutMs };
}

async function runWslExecProbe(
  exec: ExecPort,
  target: TargetConfig,
  remoteCommand: string,
): Promise<ExecResult> {
  if (target.wslDistro === undefined) {
    throw new Error(`Target "${target.name}" is missing wslDistro.`);
  }
  const startedAt = Date.now();
  const wslCommand = target.wslCommand ?? DEFAULT_WSL_COMMAND;
  const raw = await exec.execFile(
    wslCommand,
    ["-d", target.wslDistro, "--exec", "sh", "-lc", remoteCommand],
    { timeoutMs: target.timeoutMs, env: { WSL_UTF8: "1" } },
  );
  const result = withTiming(raw, startedAt, target.timeoutMs);
  if (result.exitCode !== 0 && !result.timedOut && result.stderr.trim() === "") {
    const stdoutDetail = firstNonEmptyLine(result.stdout);
    if (stdoutDetail !== undefined) {
      return { ...result, stderr: stdoutDetail };
    }
  }
  return result;
}

export async function runSshProbe(
  exec: ExecPort,
  target: TargetConfig,
  remoteCommand: string,
): Promise<ExecResult> {
  if (target.transport === "wsl-exec") {
    return await runWslExecProbe(exec, target, remoteCommand);
  }
  const startedAt = Date.now();
  const args = buildSshArgs(target, remoteCommand);
  const result = await exec.execFile(target.sshCommand, args, { timeoutMs: target.timeoutMs });
  return withTiming(result, startedAt, target.timeoutMs);
}

export async function runRemotePosixProbe(
  exec: ExecPort,
  target: TargetConfig,
  remoteCommand: string,
): Promise<ExecResult> {
  return await runSshProbe(exec, target, remoteCommand);
}

export async function runPowerShellProbe(
  exec: ExecPort,
  target: TargetConfig,
  script: string,
): Promise<ExecResult> {
  if (target.transport === "ssh") {
    return await runSshProbe(exec, target, powerShellCommand(script, target.powershellCommand));
  }
  const args = powerShellArgs(script);
  if (target.transport === "wsl-interop") {
    const primary = target.powershellCommand ?? DEFAULT_WSL_POWERSHELL_COMMAND;
    const res = await exec.execFile(primary, args, { timeoutMs: target.timeoutMs });
    if (
      target.powershellCommand === undefined &&
      res.exitCode === null &&
      !res.timedOut &&
      ENOENT_PATTERN.test(res.stderr)
    ) {
      return await exec.execFile(FALLBACK_WSL_POWERSHELL_COMMAND, args, {
        timeoutMs: target.timeoutMs,
      });
    }
    return res;
  }
  return await exec.execFile(target.powershellCommand ?? DEFAULT_POWERSHELL_COMMAND, args, {
    timeoutMs: target.timeoutMs,
  });
}
