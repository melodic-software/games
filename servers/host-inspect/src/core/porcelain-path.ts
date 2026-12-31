const FIELDS_BEFORE_PATH: ReadonlyMap<string, number> = new Map([
  ["1", 8],
  ["2", 9],
  ["u", 10],
  ["?", 1],
]);
const RENAME_KIND = "2";
const ORIG_PATH_SEPARATOR = "\t";
const C_ESCAPES: Readonly<Record<string, string>> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  '"': '"',
  "\\": "\\",
};
const C_QUOTED_TOKEN = /\\([0-7]{3})|\\(.)|([^\\]+)/gsu;
const OCTAL_RADIX = 8;
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8");

// Why: Git C-quotes non-ASCII bytes as octal UTF-8 byte sequences, not UTF-16 code units.
function unquoteGitPath(path: string): string {
  if (path.length < 2 || !path.startsWith('"') || !path.endsWith('"')) {
    return path;
  }
  const bytes: number[] = [];
  for (const [, octal, escaped, plain] of path.slice(1, -1).matchAll(C_QUOTED_TOKEN)) {
    if (octal === undefined) {
      const encoded = UTF8_ENCODER.encode(plain ?? C_ESCAPES[escaped ?? ""] ?? escaped ?? "");
      for (const byte of encoded) {
        bytes.push(byte);
      }
    } else {
      bytes.push(Number.parseInt(octal, OCTAL_RADIX));
    }
  }
  return UTF8_DECODER.decode(new Uint8Array(bytes));
}

export function parsePorcelainPath(line: string): string | undefined {
  const kind = line.slice(0, line.indexOf(" "));
  const fieldCount = FIELDS_BEFORE_PATH.get(kind);
  if (fieldCount === undefined) {
    return undefined;
  }
  let start = 0;
  for (let field = 0; field < fieldCount; field += 1) {
    const space = line.indexOf(" ", start);
    if (space === -1) {
      return undefined;
    }
    start = space + 1;
  }
  let path = line.slice(start);
  if (kind === RENAME_KIND) {
    path = path.split(ORIG_PATH_SEPARATOR, 1)[0] ?? "";
  }
  return path === "" ? undefined : unquoteGitPath(path);
}
