const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029[\]'";\uFF02\uFF07\uFF1B\uFF3B\uFF3D]/u;
const WILDCARD = /[*?]/u;
const PRINTABLE_ASCII = /^[ -~]+$/u;

export interface DefaultDatabaseEntry {
  readonly databases: readonly string[];
  readonly defaultDatabase?: string | undefined;
}

export function unsafeNameReason(name: unknown): string | undefined {
  if (typeof name !== "string" || name === "") {
    return "it is not a non-empty string";
  }
  if (!name.isWellFormed()) {
    return "it holds a lone surrogate";
  }
  if (UNSAFE_CHARACTERS.test(name)) {
    return "it holds a control or format character, a line or paragraph separator, or a bracket, quote or semicolon (fullwidth forms included)";
  }
  if (name.endsWith(" ")) {
    return "it ends in a space, which SQL Server drops when it resolves the name";
  }
  return undefined;
}

export const isPattern = (item: string): boolean => WILDCARD.test(item);

export const resolvedDefault = (entry: DefaultDatabaseEntry): string | undefined => {
  const first = entry.databases[0];
  return entry.defaultDatabase ?? (first === undefined || isPattern(first) ? undefined : first);
};

export function allowListItemReason(item: unknown): string | undefined {
  const unsafe = unsafeNameReason(item);
  if (unsafe !== undefined) {
    return unsafe;
  }
  const text = item as string;
  if (isPattern(text) && !PRINTABLE_ASCII.test(text)) {
    return "a pattern holds only printable ASCII";
  }
  if (/^[*?]+$/u.test(text)) {
    return "a pattern holds at least one literal character";
  }
  return undefined;
}

const escapeRegex = (text: string): string => text.replace(/[\\^$.+()|{}[\]]/gu, "\\$&");

export function compileAllowList(items: readonly string[]): (name: string) => boolean {
  const matchers: readonly ((name: string) => boolean)[] = items.map((item) => {
    if (!isPattern(item)) {
      return (name: string) => name === item;
    }
    const source = [...item]
      .map((c) => (c === "*" ? ".*" : c === "?" ? "." : escapeRegex(c)))
      .join("");
    const pattern = new RegExp(`^${source}$`, "su");
    return (name: string) => pattern.test(name);
  });
  return (name: string) =>
    unsafeNameReason(name) === undefined && matchers.some((matches) => matches(name));
}
