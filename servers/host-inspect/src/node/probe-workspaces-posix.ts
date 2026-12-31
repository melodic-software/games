import type { TargetConfig } from "../core/config-types.ts";
import { BARE_CANDIDATE, GIT_FATAL_EXIT } from "../core/git-policy-constants.ts";
import { TRUNCATED_MARKER } from "../core/porcelain.ts";
import { MAX_SCAN_DEPTH, SKIP_DIRS } from "./git-discovery.ts";
import {
  buildPosixBareCheckoutHelper,
  buildPosixCrossUserGuardSnippet,
  buildPosixOriginUrlAwk,
} from "./git-scripts-posix.ts";
import { shellSingleQuote } from "./remote-exec.ts";

// Why: fflush keeps each line in one pipe write so parallel probes cannot interleave.
function buildPosixStatusSummaryAwk(dirtyPathLimit: number | undefined): string {
  const countDirty =
    dirtyPathLimit === undefined
      ? 'if($0!="") dc++'
      : `if($0!=""){dc++; if(dc<=${dirtyPathLimit}){printf "===DIRTY===\\t%s\\t%s\\n", p, $0; fflush()}}`;
  return `awk -v p="$d" -v w="$wt" -v g="$gone" -v sl="$slug" 'BEGIN{b="(unknown)";u="";a=0;bh=0;dc=0} /^# branch\\.head /{b=substr($0,15); next} /^# branch\\.upstream /{u=substr($0,19); next} /^# branch\\.ab /{s=$0; gsub(/[^0-9 -]/,"",s); split(s,f," "); a=f[1]+0; bh=(f[2]<0?-f[2]:f[2])+0; next} /^#/{next} /^[^#]/{${countDirty}} END{printf "===REPO===\\t%s\\t%s\\tok\\t%s\\t%s\\t%d\\t%d\\t%d\\t%s\\t%s\\n", p, w, b, u, a, bh, dc, g, sl}'`;
}

function buildPosixCrossUserInnerProbe(checkBareCheckout: string, summarize: string): string {
  return [
    'd="$1"',
    "wt=0",
    '[ -f "$d/.git" ] && wt=1',
    buildPosixCrossUserGuardSnippet(),
    checkBareCheckout,
    'priv="$(mktemp -d)" && [ -n "$priv" ] && [ -d "$priv" ] || { printf "===REPO===\\t%s\\t%s\\tunsafe-config\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt"; exit 0; }',
    'chmod 700 "$priv" 2>/dev/null || true',
    "trap 'rm -rf \"$priv\"' EXIT",
    'if ! prepare_cross_user_gitdir "$d" "$priv"; then',
    '  printf "===REPO===\\t%s\\t%s\\tunsafe-config\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt"',
    "  exit 0",
    "fi",
    'safe_dir="$(cd "$d" 2>/dev/null && pwd -P)"',
    'if [ -z "$safe_dir" ]; then',
    '  printf "===REPO===\\t%s\\t%s\\tunsafe-config\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt"',
    "  exit 0",
    "fi",
    'set -- "$priv/config"',
    '[ -f "$priv/config.worktree" ] && set -- "$@" "$priv/config.worktree"',
    `slug="$(LC_ALL=C awk '${buildPosixOriginUrlAwk("ini")}' "$@" 2>/dev/null)"`,
    'export GIT_NO_LAZY_FETCH=1 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_DIR="$priv" GIT_OBJECT_DIRECTORY="$XU_OBJECTS" GIT_INDEX_FILE="$XU_INDEX"',
    `if LC_ALL=C grep -Eiq '${BARE_CANDIDATE}' "$@"; then`,
    '  check_bare_checkout -c "safe.directory=$safe_dir" --no-optional-locks',
    "fi",
    'set -- -c "safe.directory=$safe_dir" --no-optional-locks -c core.fsmonitor=false',
    '[ "$XU_EXCLUDES_SET" = "1" ] && set -- "$@" -c "core.excludesFile=$XU_EXCLUDES"',
    '[ "$XU_ATTRS_SET" = "1" ] && set -- "$@" -c "core.attributesFile=$XU_ATTRS"',
    'out="$(git "$@" --work-tree="$safe_dir" status --porcelain=v2 --branch --ignore-submodules=all 2>/dev/null)"',
    "rc=$?",
    'if [ "$rc" -ne 0 ]; then',
    '  printf "===REPO===\\t%s\\t%s\\texit-%s\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt" "$rc"',
    "  exit 0",
    "fi",
    'gone=""',
    'if [ "$wt" = "0" ]; then',
    '  refs="$(LC_ALL=C git -c "safe.directory=$safe_dir" --no-optional-locks -c core.fsmonitor=false for-each-ref --format=\'%(worktreepath)%09%(upstream:track)\' refs/heads 2>/dev/null)"',
    "  if [ $? -eq 0 ]; then",
    '    gone="$(printf "%s\\n" "$refs" | awk -F \'\\t\' \'$1=="" && $2=="[gone]" {c++} END {print c+0}\')"',
    "  fi",
    "fi",
    summarize,
  ].join("\n");
}

function buildPosixStandardInnerProbe(checkBareCheckout: string, summarize: string): string {
  return [
    'd="$1"',
    "wt=0",
    '[ -f "$d/.git" ] && wt=1',
    checkBareCheckout,
    'cfg="$(GIT_NO_LAZY_FETCH=1 git --no-optional-locks -C "$d" config --show-scope --list --includes 2>/dev/null)"',
    "crc=$?",
    'if [ "$crc" -ne 0 ]; then',
    '  printf "===REPO===\\t%s\\t%s\\tconfig-exit-%s\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt" "$crc"',
    "  exit 0",
    "fi",
    `slug="$(printf "%s\\n" "$cfg" | LC_ALL=C awk -F '\\t' '${buildPosixOriginUrlAwk("list")}')"`,
    'printf "%s\\n" "$cfg" | LC_ALL=C grep -Eq "^(local|worktree)[[:space:]]+(filter\\.|lfs\\.extension\\.)"',
    "grc=$?",
    'if [ "$grc" -eq 0 ]; then',
    '  printf "===REPO===\\t%s\\t%s\\tfilter\\t\\t\\t0\\t0\\t0\\t\\t%s\\n" "$d" "$wt" "$slug"',
    "  exit 0",
    "fi",
    'if [ "$grc" -gt 1 ]; then',
    '  printf "===REPO===\\t%s\\t%s\\tfilter-check-exit-%s\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt" "$grc"',
    "  exit 0",
    "fi",
    'out="$(GIT_NO_LAZY_FETCH=1 git --no-optional-locks -c core.fsmonitor=false -C "$d" status --porcelain=v2 --branch --ignore-submodules=all 2>/dev/null)"',
    "rc=$?",
    'if [ "$rc" -ne 0 ]; then',
    `  if [ "$rc" -eq ${GIT_FATAL_EXIT} ]; then check_bare_checkout --no-optional-locks -C "$d"; fi`,
    '  printf "===REPO===\\t%s\\t%s\\texit-%s\\t\\t\\t0\\t0\\t0\\t\\n" "$d" "$wt" "$rc"',
    "  exit 0",
    "fi",
    'gone=""',
    'if [ "$wt" = "0" ]; then',
    '  refs="$(GIT_NO_LAZY_FETCH=1 LC_ALL=C git --no-optional-locks -c core.fsmonitor=false -C "$d" for-each-ref --format=\'%(worktreepath)%09%(upstream:track)\' refs/heads 2>/dev/null)"',
    "  if [ $? -eq 0 ]; then",
    '    gone="$(printf "%s\\n" "$refs" | awk -F \'\\t\' \'$1=="" && $2=="[gone]" {c++} END {print c+0}\')"',
    "  fi",
    "fi",
    summarize,
  ].join("\n");
}

function buildPosixWorkspaceScript(
  maxRepos: number,
  allowCrossUser: boolean,
  dirtyPathLimit: number | undefined,
): string {
  const checkBareCheckout = buildPosixBareCheckoutHelper(allowCrossUser);
  const summarize = `printf "%s\\n" "$out" | ${buildPosixStatusSummaryAwk(dirtyPathLimit)}`;
  const innerProbe = allowCrossUser
    ? buildPosixCrossUserInnerProbe(checkBareCheckout, summarize)
    : buildPosixStandardInnerProbe(checkBareCheckout, summarize);
  const skipPattern = [...SKIP_DIRS]
    .filter((name) => name !== ".git")
    .map((name) => `*/${name}`)
    .join("|");
  const trustedDefaultsSetup = allowCrossUser
    ? [
        'xu_aclf="$(git config --global --includes --get core.autocrlf 2>/dev/null || git config --system --includes --get core.autocrlf 2>/dev/null || true)"',
        'xu_eol="$(git config --global --includes --get core.eol 2>/dev/null || git config --system --includes --get core.eol 2>/dev/null || true)"',
        'xu_aclf="$(printf "%s" "$xu_aclf" | tr \'[:upper:]\' \'[:lower:]\')"',
        'xu_eol="$(printf "%s" "$xu_eol" | tr \'[:upper:]\' \'[:lower:]\')"',
        'case "$xu_aclf" in true|false|input) ;; *) xu_aclf="" ;; esac',
        'case "$xu_eol" in lf|crlf|native) ;; *) xu_eol="" ;; esac',
        'export XU_AUTOCRLF="$xu_aclf" XU_EOL="$xu_eol" XU_EXCLUDES_SET=0 XU_EXCLUDES="" XU_ATTRS_SET=0 XU_ATTRS=""',
        "read_trusted_path() {",
        '  v="$(git config --global --includes --type=path --get "$1" 2>/dev/null)" || v="$(git config --system --includes --type=path --get "$1" 2>/dev/null)" || return 1',
        '  case "$v" in [\\\\/][\\\\/]* | \\\\\\?\\?\\\\*) return 1 ;; esac',
        '  if [ -z "$v" ] || [ -f "$v" ]; then printf "%s" "$v"; return 0; fi',
        "  return 1",
        "}",
        'if v="$(read_trusted_path core.excludesFile)"; then export XU_EXCLUDES_SET=1 XU_EXCLUDES="$v"; fi',
        'if v="$(read_trusted_path core.attributesFile)"; then export XU_ATTRS_SET=1 XU_ATTRS="$v"; fi',
      ]
    : [];

  return [
    ...trustedDefaultsSetup,
    'tmp="$(mktemp)"',
    "trap 'rm -f \"$tmp\"' EXIT",
    `max_repos=${maxRepos}`,
    "count=0",
    "seen_list=''",
    "walk() {",
    '  local d="$1" depth="$2" child',
    '  [ "$count" -gt "$max_repos" ] && return',
    '  if [ -e "$d/.git" ]; then',
    '    case "$seen_list" in *"|$d|"*) return ;; esac',
    '    seen_list="$seen_list|$d|"',
    "    count=$((count + 1))",
    `    if [ "$count" -gt "$max_repos" ]; then printf "${TRUNCATED_MARKER}\\n"; return; fi`,
    '    printf "%s\\0" "$d" >> "$tmp"',
    "    return",
    "  fi",
    `  [ "$depth" -ge ${MAX_SCAN_DEPTH} ] && return`,
    `  for child in "\${d%/}"/*; do`,
    '    [ "$count" -gt "$max_repos" ] && return',
    '    [ -d "$child" ] && [ ! -L "$child" ] || continue',
    `    case "$child" in ${skipPattern}) continue ;; esac`,
    '    walk "$child" $((depth + 1))',
    "  done",
    "}",
    'for root in "$@"; do',
    '  if [ ! -d "$root" ] || [ -L "$root" ] || [ ! -r "$root" ]; then',
    '    printf "===UNAVAILABLE===\\t%s\\n" "$root"',
    "    continue",
    "  fi",
    '  walk "$root" 0',
    "done",
    'if [ "$count" -gt 0 ]; then',
    `  xargs -0 -P 8 -I{} sh -c ${shellSingleQuote(innerProbe)} _ {} < "$tmp"`,
    "fi",
  ].join("\n");
}

export function buildPosixWorkspaceCommand(
  roots: readonly string[],
  maxRepos: number,
  osName: TargetConfig["os"],
  allowCrossUser: boolean,
  dirtyPathLimit: number | undefined,
): string {
  const script = buildPosixWorkspaceScript(maxRepos, allowCrossUser, dirtyPathLimit);
  const b64 = Buffer.from(script, "utf8").toString("base64");
  const decodeFlag = osName === "darwin" ? "-D" : "-d";
  const quotedRoots = roots.map(shellSingleQuote).join(" ");
  return `printf %s ${b64} | base64 ${decodeFlag} | sh -s -- ${quotedRoots}`;
}
