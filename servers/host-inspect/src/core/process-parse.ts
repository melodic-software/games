export interface RedactedProcess {
  readonly pid: number;
  readonly name: string;
  readonly cpuPercent: number;
  readonly memoryMb: number;
  readonly elapsed: string;
}

export interface ProcessProbeResult {
  readonly target: string;
  readonly online: boolean;
  readonly durationMs: number;
  readonly error?: string | undefined;
  readonly processes: readonly RedactedProcess[];
}

export interface ProcessFilterOptions {
  readonly filter?: string | undefined;
  readonly sortBy?: "cpu" | "memory" | undefined;
  readonly limit?: number | undefined;
}

export const LINUX_PS_ARGS = ["-eo", "pid=,comm=,pcpu=,rss=,etime=", "--sort=-pcpu"] as const;
export const DARWIN_PS_ARGS = ["-axo", "pid=,pcpu=,rss=,etime=,comm="] as const;
export const LINUX_PS_ROW =
  /^(?<pid>\d+)\s+(?<name>.+?)\s+(?<cpu>\d+(?:\.\d+)?)\s+(?<rss>\d+)\s+(?<elapsed>\S+)$/;
export const DARWIN_PS_ROW =
  /^(?<pid>\d+)\s+(?<cpu>\d+(?:\.\d+)?)\s+(?<rss>\d+)\s+(?<elapsed>\S+)\s+(?<name>.+)$/;

function sanitizeExecutableName(raw: string): string {
  const trimmed = raw.trim();
  const separator = trimmed.startsWith("/") ? "/" : "\\";
  return trimmed.slice(trimmed.lastIndexOf(separator) + 1);
}

export function parsePsOutput(stdout: string, rowPattern: RegExp): RedactedProcess[] {
  const processes: RedactedProcess[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const row = rowPattern.exec(line.trim())?.groups;
    if (row === undefined) {
      continue;
    }
    const { pid: pidText, name: rawName = "", cpu, rss, elapsed = "" } = row;
    const pid = Number(pidText);
    const name = sanitizeExecutableName(rawName);
    const cpuPercent = Number(cpu);
    const rssKb = Number(rss);
    if (!Number.isFinite(pid) || name === "") {
      continue;
    }
    processes.push({
      pid,
      name,
      cpuPercent: Number.isFinite(cpuPercent) ? cpuPercent : 0,
      memoryMb: Number.isFinite(rssKb) ? Math.round((rssKb / 1024) * 10) / 10 : 0,
      elapsed,
    });
  }
  return processes;
}

export function parseWindowsProcessOutput(stdout: string): RedactedProcess[] {
  const trimmed = stdout.trim();
  if (trimmed === "") {
    return [];
  }
  const raw = JSON.parse(trimmed) as RedactedProcess | RedactedProcess[];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((item) => typeof item.pid === "number" && typeof item.name === "string")
    .map((item) => ({
      pid: item.pid,
      name: sanitizeExecutableName(item.name),
      cpuPercent: typeof item.cpuPercent === "number" ? item.cpuPercent : 0,
      memoryMb: typeof item.memoryMb === "number" ? item.memoryMb : 0,
      elapsed: typeof item.elapsed === "string" ? item.elapsed : "",
    }));
}

export function filterAndRankProcesses(
  rows: readonly RedactedProcess[],
  options: ProcessFilterOptions,
): readonly RedactedProcess[] {
  const needle = options.filter?.trim().toLowerCase();
  const filtered =
    needle !== undefined && needle !== ""
      ? rows.filter((row) => row.name.toLowerCase().includes(needle))
      : [...rows];

  const sortBy = options.sortBy ?? "cpu";
  filtered.sort((a, b) =>
    sortBy === "memory"
      ? b.memoryMb - a.memoryMb || b.cpuPercent - a.cpuPercent
      : b.cpuPercent - a.cpuPercent || b.memoryMb - a.memoryMb,
  );

  const limit = Math.max(1, Math.min(100, options.limit ?? 20));
  return filtered.slice(0, limit);
}
