import type { TargetConfig } from "../core/config-types.ts";
import {
  DEFAULT_SYSTEMD_UNIT_TYPES,
  JOURNAL_ERR_CAP,
  MAX_HYGIENE_REPOS,
  normalizeSystemdUnitTypes,
  SYSTEMD_JOURNAL_OUTPUT_FIELDS,
  SYSTEMD_JOURNAL_OUTPUT_FORMAT,
  SYSTEMD_JOURNAL_PRIORITY,
  SYSTEMD_JOURNAL_SINCE,
  SYSTEMD_MARKERS,
  type SystemdUnitType,
} from "../core/hygiene-types.ts";
import { MAX_SCAN_DEPTH, SKIP_DIRS } from "./git-discovery.ts";
import { buildPosixCrossUserGuardSnippet } from "./git-scripts-posix.ts";
import { shellSingleQuote } from "./remote-exec.ts";

function buildPosixSystemdSnippet(
  unitTypes: readonly SystemdUnitType[] = DEFAULT_SYSTEMD_UNIT_TYPES,
): string {
  const normalized = normalizeSystemdUnitTypes(unitTypes);
  const unitTypesCsv = normalized.join(",");
  const journalUnitFlags = normalized
    .map((unitType) => `--unit=${shellSingleQuote(`*.${unitType}`)}`)
    .join(" ");

  return [
    'if [ -z "$XDG_RUNTIME_DIR" ] && [ -d "/run/user/$(id -u)" ]; then',
    '  export XDG_RUNTIME_DIR="/run/user/$(id -u)"',
    "fi",
    "if command -v systemctl >/dev/null 2>&1; then",
    '  timer_err="$(mktemp)"',
    '  timer_out="$(systemctl --user list-timers --all --no-legend --no-pager 2>"$timer_err")"',
    "  trc=$?",
    '  if [ "$trc" -eq 0 ]; then',
    `    printf "${SYSTEMD_MARKERS.available}\\t1\\n"`,
    `    printf "${SYSTEMD_MARKERS.unitTypes}\\t%s\\n" ${shellSingleQuote(unitTypesCsv)}`,
    '    tcount="$(printf "%s\\n" "$timer_out" | awk \'NF>0{c++} END{print c+0}\')"',
    `    printf "${SYSTEMD_MARKERS.timers}\\t%s\\n" "$tcount"`,
    `    systemctl --user list-units --failed --type=${unitTypesCsv} --no-legend --no-pager --plain 2>/dev/null | awk 'NF>0{printf "${SYSTEMD_MARKERS.failed}\\t%s\\n", $1}'`,
    "    if command -v journalctl >/dev/null 2>&1; then",
    `      jout="$(journalctl --user --since ${shellSingleQuote(SYSTEMD_JOURNAL_SINCE)} -p ${SYSTEMD_JOURNAL_PRIORITY} ${journalUnitFlags} --no-pager -q -n ${JOURNAL_ERR_CAP} -o ${SYSTEMD_JOURNAL_OUTPUT_FORMAT} --output-fields=${SYSTEMD_JOURNAL_OUTPUT_FIELDS} 2>/dev/null)"`,
    "      if [ $? -eq 0 ]; then",
    '        jcount="$(printf "%s\\n" "$jout" | awk \'NF>0{c++} END{print c+0}\')"',
    `        printf "${SYSTEMD_MARKERS.recentErr}\\t%s\\n" "$jcount"`,
    "      fi",
    "    fi",
    "  else",
    "    tnote=\"$(head -n 1 \"$timer_err\" 2>/dev/null | tr '\\t\\r\\n' '   ')\"",
    `    printf "${SYSTEMD_MARKERS.available}\\t0\\t%s\\n" "$tnote"`,
    "  fi",
    '  rm -f "$timer_err"',
    "else",
    `  printf "${SYSTEMD_MARKERS.available}\\t0\\tsystemctl not found\\n"`,
    "fi",
  ].join("\n");
}

function buildPosixGoneBranchSnippet(allowCrossUser: boolean): string {
  const innerProbe = allowCrossUser
    ? [
        'd="$1"',
        buildPosixCrossUserGuardSnippet(),
        'priv="$(mktemp -d)" && [ -n "$priv" ] && [ -d "$priv" ] || { printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"; exit 0; }',
        'chmod 700 "$priv" 2>/dev/null || true',
        'errf="$(mktemp)" && [ -n "$errf" ] && [ -f "$errf" ] || { rm -rf "$priv"; printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"; exit 0; }',
        'trap \'rm -rf "$priv" "$errf"\' EXIT',
        'if ! prepare_cross_user_gitdir "$d" "$priv"; then',
        '  printf "===GONE===\\t%s\\tfilter\\t0\\n" "$d"',
        "  exit 0",
        "fi",
        'safe_dir="$(cd "$d" 2>/dev/null && pwd -P)"',
        'if [ -z "$safe_dir" ]; then',
        '  printf "===GONE===\\t%s\\tfilter\\t0\\n" "$d"',
        "  exit 0",
        "fi",
        'refs="$(GIT_NO_LAZY_FETCH=1 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null LC_ALL=C GIT_DIR="$priv" GIT_OBJECT_DIRECTORY="$XU_OBJECTS" git -c "safe.directory=$safe_dir" --no-optional-locks -c core.fsmonitor=false for-each-ref --format=\'%(worktreepath)%09%(upstream:track)\' refs/heads 2>"$errf")"',
        "rrc=$?",
        'if [ "$rrc" -ne 0 ]; then',
        '  if grep -Eiq "dubious ownership|safe\\.directory|permission denied|access is denied" "$errf"; then',
        '    printf "===GONE===\\t%s\\taccess-denied\\t0\\n" "$d"',
        "  else",
        '    printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"',
        "  fi",
        "  exit 0",
        "fi",
        'gone="$(printf "%s\\n" "$refs" | awk -F \'\\t\' \'$1=="" && $2=="[gone]" {c++} END {print c+0}\')"',
        'printf "===GONE===\\t%s\\tok\\t%s\\n" "$d" "$gone"',
      ].join("\n")
    : [
        'd="$1"',
        'errf="$(mktemp)"',
        "trap 'rm -f \"$errf\"' EXIT",
        'cfg="$(GIT_NO_LAZY_FETCH=1 git --no-optional-locks -C "$d" config --show-scope --list --includes 2>"$errf")"',
        "crc=$?",
        'if [ "$crc" -ne 0 ]; then',
        '  if grep -Eiq "dubious ownership|safe\\.directory|permission denied|access is denied" "$errf"; then',
        '    printf "===GONE===\\t%s\\taccess-denied\\t0\\n" "$d"',
        "  else",
        '    printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"',
        "  fi",
        "  exit 0",
        "fi",
        'printf "%s\\n" "$cfg" | LC_ALL=C grep -Eq "^(local|worktree)[[:space:]]+(filter\\.|lfs\\.extension\\.)"',
        "grc=$?",
        'if [ "$grc" -eq 0 ]; then',
        '  printf "===GONE===\\t%s\\tfilter\\t0\\n" "$d"',
        "  exit 0",
        "fi",
        'if [ "$grc" -gt 1 ]; then',
        '  printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"',
        "  exit 0",
        "fi",
        'refs="$(GIT_NO_LAZY_FETCH=1 LC_ALL=C git --no-optional-locks -c core.fsmonitor=false -C "$d" for-each-ref --format=\'%(worktreepath)%09%(upstream:track)\' refs/heads 2>"$errf")"',
        "rrc=$?",
        'if [ "$rrc" -ne 0 ]; then',
        '  if grep -Eiq "dubious ownership|safe\\.directory|permission denied|access is denied" "$errf"; then',
        '    printf "===GONE===\\t%s\\taccess-denied\\t0\\n" "$d"',
        "  else",
        '    printf "===GONE===\\t%s\\tfailed\\t0\\n" "$d"',
        "  fi",
        "  exit 0",
        "fi",
        'gone="$(printf "%s\\n" "$refs" | awk -F \'\\t\' \'$1=="" && $2=="[gone]" {c++} END {print c+0}\')"',
        'printf "===GONE===\\t%s\\tok\\t%s\\n" "$d" "$gone"',
      ].join("\n");

  const skipPattern = [...SKIP_DIRS]
    .filter((name) => name !== ".git")
    .map((name) => `*/${name}`)
    .join("|");

  return [
    'root="$1"',
    'if [ -n "$root" ]; then',
    '  if [ ! -d "$root" ] || [ -L "$root" ] || [ ! -r "$root" ]; then',
    '    printf "===UNAVAILABLE===\\t%s\\n" "$root"',
    "  else",
    '    tmp="$(mktemp)"',
    "    trap 'rm -f \"$tmp\"' EXIT",
    "    count=0",
    "    seen_list=''",
    "    walk() {",
    '      local d="$1" depth="$2" child',
    `      [ "$count" -ge ${MAX_HYGIENE_REPOS} ] && return`,
    '      if [ -e "$d/.git" ]; then',
    '        if [ -d "$d/.git" ]; then',
    '          case "$seen_list" in *"|$d|"*) return ;; esac',
    '          seen_list="$seen_list|$d|"',
    '          printf "%s\\0" "$d" >> "$tmp"',
    "          count=$((count + 1))",
    "        fi",
    "        return",
    "      fi",
    `      [ "$depth" -ge ${MAX_SCAN_DEPTH} ] && return`,
    '      for child in "$d"/*; do',
    `        [ "$count" -ge ${MAX_HYGIENE_REPOS} ] && return`,
    '        [ -d "$child" ] && [ ! -L "$child" ] || continue',
    `        case "$child" in ${skipPattern}) continue ;; esac`,
    '        walk "$child" $((depth + 1))',
    "      done",
    "    }",
    '    walk "$root" 0',
    '    if [ "$count" -gt 0 ]; then',
    `      xargs -0 -P 8 -I{} sh -c ${shellSingleQuote(innerProbe)} _ {} < "$tmp"`,
    "    fi",
    "  fi",
    "fi",
  ].join("\n");
}

export interface PosixHygieneCommandOptions {
  readonly systemdUnitTypes?: readonly SystemdUnitType[] | undefined;
}

export function buildPosixHygieneCommand(
  target: TargetConfig,
  options: PosixHygieneCommandOptions = {},
): string {
  const parts: string[] = [];
  if (target.os === "linux") {
    parts.push(buildPosixSystemdSnippet(normalizeSystemdUnitTypes(options.systemdUnitTypes)));
  }
  if (target.reposRoot !== undefined) {
    parts.push(buildPosixGoneBranchSnippet(Boolean(target.allowCrossUserGitRepos)));
  }
  const script = parts.length > 0 ? parts.join("\n") : ":";
  const b64 = Buffer.from(script, "utf8").toString("base64");
  const decodeFlag = target.os === "darwin" ? "-D" : "-d";
  const rootArg = target.reposRoot === undefined ? "" : ` ${shellSingleQuote(target.reposRoot)}`;
  return `printf %s ${b64} | base64 ${decodeFlag} | sh -s --${rootArg}`;
}
