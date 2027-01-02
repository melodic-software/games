import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { findPackageJSON, stripTypeScriptTypes } from "node:module";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { LocalFile, typeOfFile } from "./file-at.ts";
import words from "./local-web-server.en.json" with { type: "json" };
import type { Answer } from "./request-handler.ts";

export interface Pages {
  /** The folder of the page. Our page can ask for every file in it, except hidden ones. */
  readonly folder: string;
  /** The page behind the bare address, such as "home.html". It lies directly in the folder, or what it loads would not be found. */
  readonly start: string;
  /**
   * More folders, each under its own name: { core: "/games/kites/core" }. A page at the bare address
   * then finds what it imports by its path from a folder core beside its own.
   */
  readonly folders?: Readonly<Record<string, string>>;
  /**
   * Each name that the page or one of its packages imports, and the file behind it:
   * { three: import.meta.resolve("three") }. Our page can ask for every file of these packages.
   */
  readonly packages?: Readonly<Record<string, string>>;
  /** What the page may do besides, as in a content security policy: { "connect-src": ["http://localhost:4000"] }. */
  readonly allows?: Readonly<Partial<Record<`${string}-src`, readonly string[]>>>;
}

/** Each folder that a page can ask for, and the address in front of its files. */
export const homesOf = ({ folder, folders = {}, packages = {} }: Pages) => [
  [folder, ""] as const,
  ...Object.entries(folders).map(([name, home]) => [home, `${name}/`] as const),
  ...placesOf(packages).homes,
];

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

/** Answers with the files of a page. TypeScript is sent as JavaScript, and packages are found by their names. */
export function pagesFrom({
  folder,
  start,
  folders = {},
  packages = {},
  allows = {},
}: Pages): Answer {
  if (basename(start) !== start) {
    throw new RangeError(words.startBelow.replace("{start}", start));
  }
  const { imports } = placesOf(packages);
  const [, ...homes] = homesOf({ folder, start, folders, packages });

  function rulesWith(...scripts: readonly string[]): string {
    const added: Pages["allows"] = {
      ...allows,
      "script-src": [...(allows["script-src"] ?? []), ...scripts],
    };
    return [...new Set([...Object.keys(usual), ...Object.keys(added)])]
      .map((name) => [name, ...(usual[name] ?? []), ...(added[name as "img-src"] ?? [])].join(" "))
      .join("; ");
  }

  function withPackages(page: string, name: string, type: string): Response {
    const up = name.split("/").map((_, depth) => (depth === 0 ? "." : ".."));
    const map = JSON.stringify({
      imports: Object.fromEntries(
        [...imports].map(([one, address]) => [one, [...up, address].join("/")]),
      ),
    });
    const mark = createHash("sha256").update(map).digest("base64");
    const content = page.replace(
      /<script\b/,
      (first) => `<script type="importmap">${map}</script>\n    ${first}`,
    );
    return pageWith(content, type, rulesWith(`'sha256-${mark}'`));
  }

  return async ({ rest }) => {
    const name = rest || start;
    const [home, address] = homes.findLast(([, one]) => name.startsWith(one)) ?? [folder, ""];
    const file = await fileIn(home, name.slice(address.length));
    if (!file) {
      return undefined;
    }
    const type = typeOfFile(file);
    const ending = extname(file).toLowerCase();
    if (ending === ".ts") {
      return pageWith(stripTypeScriptTypes(await readFile(file, "utf8")), type, rulesWith());
    }
    return ending === ".html" && imports.size > 0
      ? withPackages(await readFile(file, "utf8"), name, type)
      : new LocalFile(file, { "content-type": type, "content-security-policy": rulesWith() });
  };
}

function placesOf(packages: Readonly<Record<string, string>>) {
  const homes = new Map<string, string>();
  const imports = new Map<string, string>();
  const shortestFirst = Object.entries(packages).toSorted(
    ([one], [other]) => one.length - other.length,
  );
  for (const [name, entry] of shortestFirst) {
    const path = fileURLToPath(entry);
    const home = dirname(findPackageJSON(entry) ?? path);
    const address = homes.get(home) ?? `packages/${name}/`;
    homes.set(home, address);
    imports.set(name, address + relative(home, path).replaceAll(sep, "/"));
  }
  return { homes: [...homes], imports };
}

const pageWith = (content: string, type: string, rules: string): Response =>
  new Response(content, { headers: { "content-type": type, "content-security-policy": rules } });

async function fileIn(folder: string, name: string): Promise<string | undefined> {
  if (isHidden(name.split("/"))) {
    return undefined;
  }
  const home = await realpath(folder);
  const file = await realpath(join(folder, name)).catch(() => undefined);
  const isInside = file?.startsWith(home + sep) && !isHidden(relative(home, file).split(sep));
  return isInside ? file : undefined;
}

const isHidden = (parts: readonly string[]): boolean =>
  parts.some((part) => part === "" || part.startsWith("."));
