import { type Dirent, lstatSync, readdirSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const SEGMENT = /^[A-Za-z0-9._-]+$/;

export class Refusal extends Error {}

export interface DiscoveredFile {
  readonly segments: readonly string[];
  readonly path: string;
  readonly size: number;
}

interface WalkContext {
  readonly maxFiles: number;
  readonly files: DiscoveredFile[];
}

export const byName = (a: { readonly name: string }, b: { readonly name: string }): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

export function isSafeSegment(name: string): boolean {
  return (
    name.length > 0 &&
    name !== "." &&
    name !== ".." &&
    !name.includes("\0") &&
    !name.includes("/") &&
    !name.includes("\\") &&
    SEGMENT.test(name)
  );
}

export function resolveContainedPath(baseDir: string, segment: string): string {
  if (!isSafeSegment(segment)) {
    throw new Refusal("path-segment");
  }
  const base = resolve(baseDir);
  const candidate = resolve(base, segment);
  const rel = relative(base, candidate);
  if (
    rel === "" ||
    rel === "." ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    rel.startsWith("../") ||
    rel.startsWith("..\\") ||
    isAbsolute(rel) ||
    rel !== segment
  ) {
    throw new Refusal("path-segment");
  }
  return candidate;
}

function recordMarkdownFile(entryName: string, file: DiscoveredFile, context: WalkContext): void {
  if (entryName.startsWith(".") || !entryName.endsWith(".md")) {
    return;
  }
  context.files.push(file);
  if (context.files.length > context.maxFiles) {
    throw new Refusal("file-count");
  }
}

function visitSkillEntry(
  dir: string,
  entry: Dirent,
  prefix: readonly string[],
  context: WalkContext,
): void {
  const fullPath = resolveContainedPath(dir, entry.name);
  const stat = lstatSync(fullPath);
  if (entry.isSymbolicLink() || stat.isSymbolicLink()) {
    throw new Refusal("file-type");
  }
  if (stat.isDirectory()) {
    if (!entry.name.startsWith(".")) {
      walkSkillDirectory(fullPath, [...prefix, entry.name], context);
    }
    return;
  }
  if (stat.isFile()) {
    recordMarkdownFile(
      entry.name,
      { segments: [...prefix, entry.name], path: fullPath, size: stat.size },
      context,
    );
    return;
  }
  throw new Refusal("file-type");
}

function walkSkillDirectory(dir: string, prefix: readonly string[], context: WalkContext): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort(byName)) {
    visitSkillEntry(dir, entry, prefix, context);
  }
}

export function discoverSkillFiles(dir: string, maxFiles: number): DiscoveredFile[] {
  const files: DiscoveredFile[] = [];
  walkSkillDirectory(dir, [], { maxFiles, files });
  return files;
}
