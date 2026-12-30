const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029[\]'";\uFF02\uFF07\uFF1B\uFF3B\uFF3D]/u;
const WILDCARD = /[*?]/u;
const PRINTABLE_ASCII = /^[ -~]+$/u;

export function unsafeNameReason(name: string): string | undefined {
  if (name === "") {
    return "it is not a non-empty string";
  }
  if (!name.isWellFormed()) {
    return "it holds a lone surrogate";
  }
  if (UNSAFE_CHARACTERS.test(name)) {
    return "it holds a control or format character, a line or paragraph separator, or a bracket, quote or semicolon";
  }
  if (name.endsWith(" ")) {
    return "it ends in a space, which SQL Server drops when it resolves the name";
  }
  return undefined;
}

export const isPattern = (item: string): boolean => WILDCARD.test(item);

export const resolvedDefault = (entry: {
  readonly databases: readonly string[];
  readonly defaultDatabase?: string | undefined;
}): string | undefined =>
  entry.defaultDatabase ?? (isPattern(entry.databases[0] ?? "") ? undefined : entry.databases[0]);

export function allowListItemReason(item: string): string | undefined {
  const unsafe = unsafeNameReason(item);
  if (unsafe !== undefined) {
    return unsafe;
  }
  if (isPattern(item) && !PRINTABLE_ASCII.test(item)) {
    return "a pattern holds only printable ASCII";
  }
  if (/^[*?]+$/u.test(item)) {
    return "a pattern holds at least one literal character";
  }
  return undefined;
}

const escapeRegex = (text: string): string => text.replace(/[\\^$.+()|{}[\]]/gu, "\\$&");

export function compileAllowList(items: readonly string[]): (name: string) => boolean {
  const matchers = items.map((item) => {
    if (!isPattern(item)) {
      return (name: string): boolean => name === item;
    }
    const source = [...item]
      .map((ch) => (ch === "*" ? ".*" : ch === "?" ? "." : escapeRegex(ch)))
      .join("");
    const pattern = new RegExp(`^${source}$`, "su");
    return (name: string): boolean => pattern.test(name);
  });
  return (name: string): boolean =>
    unsafeNameReason(name) === undefined && matchers.some((matches) => matches(name));
}
