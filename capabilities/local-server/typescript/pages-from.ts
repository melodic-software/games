import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { Answer } from "./answers.ts";
import { LocalFile, typeOfFile } from "./file-at.ts";

export interface Pages {
  /** The folder of the page. Our page can ask for every file in it that a page can use. */
  readonly folder: string;
  /** The page behind the bare address, such as "home.html". */
  readonly start: string;
  /** What the page imports by name, and where it begins: { three: import.meta.resolve("three") }. */
  readonly packages?: Readonly<Record<string, string>>;
  /** What the page may do besides, as in a content security policy: { "connect-src": ["http://localhost:4000"] }. */
  readonly allows?: Readonly<Partial<Record<`${string}-src`, readonly string[]>>>;
}

const usual: Readonly<Record<string, readonly string[]>> = {
  "default-src": ["'none'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:"],
  "font-src": ["'self'"],
  "media-src": ["'self'"],
  "connect-src": ["'self'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-ancestors": ["'none'"],
};
const packagesAddress = "packages/";

/** Answers with the files of a page. TypeScript is sent as JavaScript, and packages are found by their names. */
export function pagesFrom({ folder, start, packages = {}, allows = {} }: Pages): Answer {
  const entries = Object.entries(packages).map(([name, entry]) => {
    const path = fileURLToPath(entry);
    const home = `${packagesAddress}${name}/`;
    return {
      name,
      home,
      folder: dirname(path),
      start: `${home}${path.slice(dirname(path).length + 1)}`,
    };
  });

  function rulesWith(...scripts: readonly string[]): string {
    const added: Pages["allows"] = {
      ...allows,
      "script-src": [...(allows["script-src"] ?? []), ...scripts],
    };
    return [...new Set([...Object.keys(usual), ...Object.keys(added)])]
      .map((name) => [name, ...(usual[name] ?? []), ...(added[name as "img-src"] ?? [])].join(" "))
      .join("; ");
  }

  function withPackages(page: string, name: string): Response {
    const up = name.split("/").map((_, depth) => (depth === 0 ? "." : ".."));
    const map = JSON.stringify({
      imports: Object.fromEntries(entries.map((one) => [one.name, [...up, one.start].join("/")])),
    });
    const mark = createHash("sha256").update(map).digest("base64");
    const content = page.replace(
      /<script\b/,
      (first) => `<script type="importmap">${map}</script>\n    ${first}`,
    );
    return pageWith(content, "text/html; charset=utf-8", rulesWith(`'sha256-${mark}'`));
  }

  return async ({ rest }) => {
    const name = rest || start;
    const found = entries.find(({ home }) => name.startsWith(home));
    const file = found
      ? await fileIn(found.folder, name.slice(found.home.length))
      : await fileIn(folder, name);
    if (!file) {
      return undefined;
    }
    const type = typeOfFile(file) ?? "";
    if (extname(file) === ".ts") {
      return pageWith(stripTypeScriptTypes(await readFile(file, "utf8")), type, rulesWith());
    }
    return extname(file) === ".html" && entries.length > 0
      ? withPackages(await readFile(file, "utf8"), name)
      : new LocalFile(file, { "content-type": type, "content-security-policy": rulesWith() });
  };
}

const pageWith = (content: string, type: string, rules: string): Response =>
  new Response(content, {
    headers: { "content-type": type, "content-security-policy": rules },
  });

async function fileIn(folder: string, name: string): Promise<string | undefined> {
  const isHidden = name.split("/").some((part) => part === "" || part.startsWith("."));
  if (isHidden || !typeOfFile(name)) {
    return undefined;
  }
  const home = await realpath(folder);
  const file = await realpath(join(folder, name)).catch(() => undefined);
  return file?.startsWith(home + sep) ? file : undefined;
}
