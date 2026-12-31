export const UNSAFE_CROSS_USER_CONFIG_REASON =
  "Repository .git/config contains disallowed execution/include directives or symlinked config; skipped for cross-user read-only safety.";

export const FILTER_SKIP_REASON =
  "Repository defines repo-local Git filter or LFS extension hooks (filter.* / lfs.extension.*); skipped for read-only safety.";

export const MAX_CONFIG_BYTES = 262_144;
export const MAX_POINTER_BYTES = 4096;
export const MAX_SHALLOW_BYTES = 1024 * 1024;
export const MAX_PACKED_REFS_BYTES = 16 * 1024 * 1024;

export const GIT_FATAL_EXIT = 128;
export const BARE_CHECKOUT_KIND = "bare-checkout";
export const BARE_CANDIDATE = '^[ \t]*bare([ \t]*=[ \t]*"?(true|yes|on|1)"?)?[ \t]*$';
export const BARE_CANDIDATE_PATTERN = new RegExp(BARE_CANDIDATE, "im");

export const PARENT_TRAVERSAL_PATTERN = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
export const UNC_OR_DEVICE_PREFIX_PATTERN = /^(?:[\\/]{2}|\\\?\?\\)/;
export const REPO_FILTER_HOOK_PATTERN = /^(local|worktree)\t(filter\.|lfs\.extension\.)/m;
export const ACCESS_DENIED_PATTERN =
  /dubious ownership|safe\.directory|permission denied|access is denied/i;

export const DANGEROUS_SECTIONS = [
  "filter",
  "include",
  "includeif",
  "credential",
  "alias",
  "difftool",
  "mergetool",
  "gpg",
  "pager",
  "uploadpack",
  "receivepack",
] as const;

export const DANGEROUS_KEYS = [
  "fsmonitor",
  "sshcommand",
  "hookspath",
  "pager",
  "external",
  "credential",
  "uploadpack",
  "receivepack",
  "alias",
  "filter",
  "gitproxy",
  "askpass",
  "editor",
  "textconv",
  "driver",
  "clean",
  "smudge",
  "process",
  "extension",
  "alternaterefscommand",
  "program",
  "cmd",
  "command",
  "helper",
  "worktree",
  "excludesfile",
  "attributesfile",
] as const;

export const ALLOWED_CORE_KEYS = [
  "repositoryformatversion",
  "filemode",
  "bare",
  "logallrefupdates",
  "ignorecase",
  "precomposeunicode",
  "autocrlf",
  "symlinks",
  "eol",
  "safecrlf",
  "quotepath",
  "longpaths",
] as const;

export const ALLOWED_EXTENSIONS_KEYS = ["objectformat", "refstorage", "worktreeconfig"] as const;
export const ALLOWED_REMOTE_KEYS = ["url", "fetch"] as const;
export const ALLOWED_BRANCH_KEYS = ["remote", "merge"] as const;

const ALLOWED_REFSTORAGE_VALUES = ["files", "reftable"] as const;
const ALLOWED_OBJECTFORMAT_VALUES = ["sha1", "sha256"] as const;
const ALLOWED_BOOL_VALUES = ["true", "false", "yes", "no", "on", "off", "1", "0"] as const;

function quotedAndPlainAlt(values: readonly string[]): string {
  return [...values, ...values.map((v) => `"${v}"`)].join("|");
}

export const DANGEROUS_SECTIONS_ALT = DANGEROUS_SECTIONS.join("|");
export const DANGEROUS_KEYS_ALT = DANGEROUS_KEYS.join("|");
export const ALLOWED_CORE_KEYS_ALT = ALLOWED_CORE_KEYS.join("|");
export const ALLOWED_EXTENSIONS_KEYS_ALT = ALLOWED_EXTENSIONS_KEYS.join("|");
export const ALLOWED_REMOTE_KEYS_ALT = ALLOWED_REMOTE_KEYS.join("|");
export const ALLOWED_BRANCH_KEYS_ALT = ALLOWED_BRANCH_KEYS.join("|");
export const ALLOWED_REFSTORAGE_ALT = quotedAndPlainAlt(ALLOWED_REFSTORAGE_VALUES);
export const ALLOWED_OBJECTFORMAT_ALT = quotedAndPlainAlt(ALLOWED_OBJECTFORMAT_VALUES);
export const ALLOWED_BOOL_ALT = quotedAndPlainAlt(ALLOWED_BOOL_VALUES);

export const ALLOWED_AUTOCRLF_VALUE = /^(?:true|false|input)$/i;
export const ALLOWED_EOL_VALUE = /^(?:lf|crlf|native)$/i;

export function bareCheckoutError(scope: string | undefined): string {
  const action =
    scope === "local" || scope === "worktree"
      ? `--${scope} core.bare false`
      : "--show-scope --get core.bare";
  return `core.bare=true with an existing index. If this is meant to be a working tree, run git -C <repo> config ${action}`;
}
