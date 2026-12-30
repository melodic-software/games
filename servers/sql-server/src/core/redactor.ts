const MARK = "[redacted]";
const ESCAPE_LEVELS = 3;
const MIN_BASE64_RUN = 8;

const MIN_SUBSTRING_LENGTH = 4;

const PAIR_VALUE = String.raw`(?:\{[^}]*(?:\}\}[^}]*)*(?:\}|$)|"[^"]*(?:""[^"]*)*(?:"|$)|'[^']*(?:''[^']*)*(?:'|$)|[^;\r\n]*)`;
const PASSWORD_WORD =
  "[Pp](?:[Aa][Ss][Ss](?:[Ww](?:[Oo][Rr][Dd]|[Dd])|[Pp][Hh][Rr][Aa][Ss][Ee])|[Ww][Dd])";
const PASSWORD_KEY = String.raw`(?:(?:(?<![\p{L}\p{N}])|(?<=[\p{Ll}\p{N}])(?=P)|(?<=\p{L})(?=P\p{Ll}))${PASSWORD_WORD}|(?<=\p{Lu})(?:PASSWORD|PASSWD|PASSPHRASE|PWD))(?![\p{L}\p{N}])`;
const QUOTED_VALUE = String.raw`\\"(?:[^"\\\r\n]|\\[^"\r\n])*\\"|"(?:[^"\\\r\n]|\\.)*"(?![^\s;,.!?)\]}"'\\])|'[^'\r\n]*'(?![^\s;,.!?)\]}"'\\])`;

const PASSWORD_PAIR = new RegExp(String.raw`(${PASSWORD_KEY})(\s*=\s*)${PAIR_VALUE}`, "gu");
const PASSWORD_LINE = new RegExp(
  String.raw`^([ \t]*[^\s:=]*?${PASSWORD_KEY})([ \t]*:[ \t]*)${PAIR_VALUE}`,
  "gmu",
);
const PASSWORD_COLON = new RegExp(
  String.raw`(${PASSWORD_KEY})([ \t]*:[ \t]*)(${QUOTED_VALUE}|[^\s;"\\]+)`,
  "gu",
);
const JSON_PASSWORD = new RegExp(
  String.raw`("[^"\\]*?${PASSWORD_KEY}"\s*:\s*)"[^"\\]*(?:\\.[^"\\]*)*(?:"|$)`,
  "gu",
);
const QUOTED_KEY = new RegExp(
  String.raw`(${PASSWORD_KEY}(\\?["']))(\s*:\s*)(${QUOTED_VALUE}|[^\s,;{}\[\]"'\\]+)`,
  "gu",
);
const DASH_FLAG = new RegExp(
  String.raw`((?<![\p{L}\p{N}_-])--?[\p{L}\p{N}_-]*?${PASSWORD_KEY})([ \t]+)(?!-)(${QUOTED_VALUE}|[^\s;"\\]+)`,
  "gu",
);
const URL_USERINFO = /(:\/\/[^\s:/]*:)[^\s/]*(?=@)/gu;
const SQL_CLIENT_LINE = /(?<![\w-])(?:sqlcmd|bcp|osql)(?![\w-])[^\r\n]*/giu;
const SQL_CLIENT_FLAG = new RegExp(
  String.raw`(?<!\S)(-P)([ \t]*)(?!-)(${QUOTED_VALUE}|[^\s;"\\]+)`,
  "gu",
);
const MYSQL_CLIENT_LINE =
  /(?<![\w-])(?:mysql(?:dump|admin|sh|import|check)?|mariadb(?:-dump|-admin)?)(?![\w-])[^\r\n]*/giu;
const MYSQL_CLIENT_FLAG = new RegExp(
  String.raw`(?<!\S)(-p)()(?!-)(${QUOTED_VALUE}|[^\s;"\\]+)`,
  "gu",
);

const markValue = (value: string, bareQuote = ""): string => {
  const open = value.startsWith('\\"') ? '\\"' : /^["']/.test(value) ? (value[0] ?? "") : "";
  return open !== "" && value.length >= 2 * open.length && value.endsWith(open)
    ? `${open}${MARK}${open}`
    : `${bareQuote}${MARK}${bareQuote}`;
};

const maskPair = (_match: string, key: string, separator: string): string =>
  `${key}${separator}${MARK}`;
const maskPairValue = (_match: string, key: string, separator: string, value: string): string =>
  `${key}${separator}${markValue(value)}`;

const escapeForJson = (value: string): string => JSON.stringify(value).slice(1, -1);

const escapeNonAscii = (value: string, upper: boolean): string =>
  value.replace(/[\u0080-\uffff]/g, (unit) => {
    const hex = unit.charCodeAt(0).toString(16).padStart(4, "0");
    return `\\u${upper ? hex.toUpperCase() : hex}`;
  });

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

const toBase64Url = (text: string): string =>
  text.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

function base64Forms(value: string): string[] {
  const bytes = new TextEncoder().encode(value);
  const forms = [bytesToBase64(bytes)];
  for (let skip = 0; skip < 3; skip += 1) {
    const whole = Math.floor((bytes.length - skip) / 3) * 3;
    if (whole > 0) {
      forms.push(bytesToBase64(bytes.subarray(skip, skip + whole)));
    }
  }
  return forms
    .filter((form) => form.replace(/=+$/, "").length >= MIN_BASE64_RUN)
    .flatMap((form) => [form, toBase64Url(form)]);
}

function urlForms(value: string): string[] {
  try {
    const encoded = encodeURIComponent(value);
    return [encoded, encoded.replaceAll("%20", "+")];
  } catch {
    return [];
  }
}

function xmlForms(value: string): string[] {
  const base = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
  return [base.replaceAll("'", "&apos;"), base.replaceAll("'", "&#39;")];
}

function variantsOf(value: string): string[] {
  const jsonLevels = [value];
  let current = value;
  for (let level = 0; level < ESCAPE_LEVELS; level += 1) {
    const next = escapeForJson(current);
    if (next === current) {
      break;
    }
    jsonLevels.push(next);
    current = next;
  }
  const doubledQuotes = value.replaceAll('"', '""');
  return [
    ...jsonLevels,
    ...jsonLevels.flatMap((form) => [escapeNonAscii(form, false), escapeNonAscii(form, true)]),
    ...urlForms(value),
    ...base64Forms(value),
    value.replaceAll("'", "''"),
    value.replaceAll("}", "}}"),
    doubledQuotes,
    `"${doubledQuotes}"`,
    ...xmlForms(value),
  ].filter((variant) => variant !== "");
}

function quotedForms(value: string): Array<[string, string]> {
  const forms: Array<[string, string]> = [];
  let quote = '"';
  let content = escapeForJson(value);
  for (let level = 0; level < ESCAPE_LEVELS; level += 1) {
    forms.push([`${quote}${content}${quote}`, `${quote}${MARK}${quote}`]);
    quote = escapeForJson(quote);
    content = escapeForJson(content);
  }
  return forms;
}

function replaceVariants(text: string, byUnit: Map<number, Array<[string, string]>>): string {
  let out = "";
  let last = 0;
  let index = 0;
  while (index < text.length) {
    const hit = byUnit.get(text.charCodeAt(index))?.find(([v]) => text.startsWith(v, index));
    if (hit === undefined) {
      index += 1;
    } else {
      out += text.slice(last, index) + hit[1];
      index += hit[0].length;
      last = index;
    }
  }
  return last === 0 ? text : out + text.slice(last);
}

export interface Redactor {
  register(value: unknown): void;
  redactValues(text: string): string;
  redact(text: string): string;
}

export function createRedactor(): Redactor {
  const registered = new Map<string, string>();
  const whole = new Set<string>();
  let byUnit = new Map<number, Array<[string, string]>>();

  const redactValues = (text: string): string => {
    if (whole.has(text)) {
      return MARK;
    }
    return byUnit.size === 0 ? text : replaceVariants(text, byUnit);
  };

  return {
    register(value: unknown): void {
      if (typeof value !== "string" || value === "") {
        return;
      }
      if (value.length < MIN_SUBSTRING_LENGTH) {
        whole.add(value);
        for (const [form, replacement] of quotedForms(value)) {
          registered.set(form, replacement);
        }
      } else {
        for (const variant of variantsOf(value)) {
          registered.set(variant, MARK);
        }
      }
      byUnit = Map.groupBy(
        [...registered].sort(([a], [b]) => b.length - a.length),
        ([variant]) => variant.charCodeAt(0),
      );
    },
    redactValues,
    redact(text: string): string {
      return redactValues(text)
        .replace(JSON_PASSWORD, (_match, key: string) => `${key}"${MARK}"`)
        .replace(URL_USERINFO, (_match, prefix: string) => `${prefix}${MARK}`)
        .replace(PASSWORD_PAIR, maskPair)
        .replace(PASSWORD_LINE, maskPair)
        .replace(PASSWORD_COLON, maskPairValue)
        .replace(
          QUOTED_KEY,
          (_match, key: string, quote: string, separator: string, value: string) =>
            `${key}${separator}${markValue(value, quote)}`,
        )
        .replace(DASH_FLAG, maskPairValue)
        .replace(SQL_CLIENT_LINE, (line) => line.replace(SQL_CLIENT_FLAG, maskPairValue))
        .replace(MYSQL_CLIENT_LINE, (line) => line.replace(MYSQL_CLIENT_FLAG, maskPairValue));
    },
  };
}
