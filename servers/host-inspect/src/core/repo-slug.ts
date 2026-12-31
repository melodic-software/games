const VALID_SLUG_SEGMENT = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const ALLOWED_REMOTE_PROTOCOLS = new Set(["https:", "http:", "ssh:", "git:"]);
const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:[\\/]/;
const SCP_SSH_REMOTE_PATTERN = /^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9][A-Za-z0-9._-]*):([^\s]+)$/;
const LOCAL_ORIGIN_CONFIG_LINE = /^(?:local|worktree)\tremote\.origin\.url=(.+)$/i;
const ORIGIN_SECTION_HEADER = /^\[\s*remote\s+"origin"\s*\]$/i;
const INI_URL_LINE = /^\s*url\s*=\s*(.+)$/i;
const REPO_SLUG_PATH_PATTERN =
  /(?:^|[/\\])(?:github\.com|gitlab\.com|bitbucket\.org)[/\\]([A-Za-z0-9._-]+)[/\\]([A-Za-z0-9._-]+)(?:[/\\]|$)/i;

function isSafeSlugSegment(value: string): boolean {
  return value !== "." && value !== ".." && VALID_SLUG_SEGMENT.test(value);
}

export function isValidRepoSlug(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "" || /[\0\r\n\t\s]/.test(trimmed)) {
    return false;
  }
  const parts = trimmed.split("/");
  if (parts.length !== 2) {
    return false;
  }
  return isSafeSlugSegment(parts[0] ?? "") && isSafeSlugSegment(parts[1] ?? "");
}

function unquoteConfigValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function extractSlugFromRemotePath(rawPath: string): string | undefined {
  if (rawPath.includes("\\")) {
    return undefined;
  }
  const trimmed = rawPath
    .replace(/^\/+/, "")
    .replace(/(?<!\/)\/+$/, "")
    .replace(/\.git$/i, "")
    .replace(/(?<!\/)\/+$/, "");
  if (trimmed === "") {
    return undefined;
  }
  const segments = trimmed.split("/");
  if (segments.length < 2) {
    return undefined;
  }
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    return undefined;
  }
  const owner = segments.at(-2) ?? "";
  const repo = segments.at(-1) ?? "";
  if (!isSafeSlugSegment(owner) || !isSafeSlugSegment(repo)) {
    return undefined;
  }
  return `${owner}/${repo}`;
}

export function deriveRepoSlugFromRemoteUrl(rawUrl: string): string | undefined {
  if (/[\0\r\n]/.test(rawUrl)) {
    return undefined;
  }
  const trimmed = unquoteConfigValue(rawUrl);
  if (trimmed === "" || /[\t\s\\]/.test(trimmed) || WINDOWS_DRIVE_PREFIX.test(trimmed)) {
    return undefined;
  }
  if (trimmed.includes("://")) {
    try {
      const parsed = new URL(trimmed);
      if (!ALLOWED_REMOTE_PROTOCOLS.has(parsed.protocol.toLowerCase()) || parsed.hostname === "") {
        return undefined;
      }
      return extractSlugFromRemotePath(parsed.pathname);
    } catch {
      return undefined;
    }
  }
  const scp = SCP_SSH_REMOTE_PATTERN.exec(trimmed);
  const scpPath = scp?.[2];
  if (scpPath === undefined || scpPath.startsWith("//")) {
    return undefined;
  }
  return extractSlugFromRemotePath(scpPath);
}

export function deriveRepoSlugFromPath(workspacePath: string): string | undefined {
  const match = REPO_SLUG_PATH_PATTERN.exec(workspacePath);
  if (match?.[1] === undefined || match[2] === undefined) {
    return undefined;
  }
  return `${match[1]}/${match[2]}`;
}

export function parseRepoSlugOrUrl(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return undefined;
  }
  return isValidRepoSlug(trimmed) ? trimmed : deriveRepoSlugFromRemoteUrl(trimmed);
}

export function extractOriginSlugFromGitConfigList(stdout: string): string | undefined {
  let firstLocal: string | undefined;
  let firstWorktree: string | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    const match = LOCAL_ORIGIN_CONFIG_LINE.exec(line);
    if (match?.[1] === undefined) {
      continue;
    }
    const scope = line.slice(0, line.indexOf("\t")).toLowerCase();
    if (scope === "worktree") {
      firstWorktree ??= match[1];
    } else if (scope === "local") {
      firstLocal ??= match[1];
    }
  }
  const winningUrl = firstWorktree ?? firstLocal;
  return winningUrl === undefined ? undefined : deriveRepoSlugFromRemoteUrl(winningUrl);
}

function findFirstOriginUrlInIni(body: string | undefined): string | undefined {
  if (body === undefined) {
    return undefined;
  }
  let inOrigin = false;
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) {
      inOrigin = ORIGIN_SECTION_HEADER.test(trimmed);
      continue;
    }
    if (!inOrigin) {
      continue;
    }
    const match = INI_URL_LINE.exec(trimmed);
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }
  return undefined;
}

export function extractOriginSlugFromSanitizedConfig(
  sanitizedConfig: string,
  sanitizedWorktreeConfig?: string,
): string | undefined {
  const winningUrl =
    findFirstOriginUrlInIni(sanitizedWorktreeConfig) ?? findFirstOriginUrlInIni(sanitizedConfig);
  return winningUrl === undefined ? undefined : deriveRepoSlugFromRemoteUrl(winningUrl);
}
