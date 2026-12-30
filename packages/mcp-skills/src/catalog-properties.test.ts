import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { describe, it } from "node:test";

import { loadSkillCatalog } from "./catalog.ts";
import { isSafeSegment, Refusal, resolveContainedPath } from "./path-safety.ts";

interface Rng {
  next(): number;
  int(min: number, max: number): number;
  bool(probability?: number): boolean;
  pick<T>(items: readonly T[]): T;
}

function createPrng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    bool(probability = 0.5) {
      return next() < probability;
    },
    pick<T>(items: readonly T[]): T {
      const value = items[Math.floor(next() * items.length)];
      if (value === undefined) {
        throw new Error("Cannot pick from empty array");
      }
      return value;
    },
  };
}

interface PropertyFailure<T> {
  readonly seed: number;
  readonly iteration: number;
  readonly original: T;
  readonly minimal: T;
  readonly shrinks: number;
  readonly error: unknown;
}

function shrinkCounterexample<T>(
  initial: T,
  shrink: (value: T) => readonly T[],
  check: (value: T) => void,
  maxSteps = 200,
): { readonly minimal: T; readonly shrinks: number; readonly error: unknown } {
  let current = initial;
  let lastError: unknown;
  try {
    check(current);
  } catch (error) {
    lastError = error;
  }
  let shrinks = 0;
  while (shrinks < maxSteps) {
    let improved = false;
    for (const candidate of shrink(current)) {
      try {
        check(candidate);
      } catch (error) {
        current = candidate;
        lastError = error;
        shrinks += 1;
        improved = true;
        break;
      }
    }
    if (!improved) {
      break;
    }
  }
  return { minimal: current, shrinks, error: lastError };
}

function runProperty<T>(options: {
  readonly seed: number;
  readonly runs: number;
  readonly generate: (rng: Rng) => T;
  readonly shrink: (value: T) => readonly T[];
  readonly check: (value: T) => void;
}): PropertyFailure<T> | undefined {
  const rng = createPrng(options.seed);
  for (let iteration = 0; iteration < options.runs; iteration += 1) {
    const sample = options.generate(rng);
    try {
      options.check(sample);
    } catch {
      const reduced = shrinkCounterexample(sample, options.shrink, options.check);
      return {
        seed: options.seed,
        iteration,
        original: sample,
        minimal: reduced.minimal,
        shrinks: reduced.shrinks,
        error: reduced.error,
      };
    }
  }
  return undefined;
}

function assertProperty<T>(options: {
  readonly seed: number;
  readonly runs: number;
  readonly generate: (rng: Rng) => T;
  readonly shrink: (value: T) => readonly T[];
  readonly check: (value: T) => void;
}): void {
  const failure = runProperty(options);
  if (failure !== undefined) {
    const detail = failure.error instanceof Error ? failure.error.message : String(failure.error);
    assert.fail(
      `Property failed (seed=${failure.seed}, run=${failure.iteration}, shrinks=${failure.shrinks}): ` +
        `${detail}\nMinimal counterexample: ${JSON.stringify(failure.minimal)}`,
    );
  }
}

function shrinkString(input: string): string[] {
  if (input.length === 0) {
    return [];
  }
  const candidates = new Set<string>();
  const half = Math.floor(input.length / 2);
  if (half > 0) {
    candidates.add(input.slice(0, half));
    candidates.add(input.slice(half));
  }
  for (let i = 0; i < input.length; i += 1) {
    candidates.add(`${input.slice(0, i)}${input.slice(i + 1)}`);
  }
  candidates.delete(input);
  return [...candidates];
}

const sha256 = (text: string): string =>
  `sha256:${createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex")}`;

const makeSkillMd = (name: string): string =>
  `---\nname: ${name}\ndescription: Skill notes for ${name}.\n---\n\n# ${name}\n`;

const SKILL_NAME_TOKENS = ["alpha", "beta", "guide", "notes", "ref", "doc-1", "v2"] as const;
const SAFE_TOKENS = ["alpha", "beta", "guide", "notes", "ref", "doc-1", "v2_0"] as const;
const NON_MD_EXTS = [".mjs", ".ts", ".json", ".txt", ".png", ".yaml", ""] as const;
const TRAVERSAL_FRAGMENTS = [
  "..",
  ".",
  "../",
  "..\\",
  "%2e%2e",
  "%2E%2E",
  "%2f",
  "%5c",
  "\0",
  "/",
  "\\",
  ":",
  "C:\\Windows\\win.ini",
  "/etc/passwd",
  "file:///etc/passwd",
  "two words",
  "tab\tname",
] as const;

interface GeneratedEntry {
  readonly relPath: string;
  readonly content: string;
  readonly expectedServed: boolean;
}

interface GeneratedTree {
  readonly skillName: string;
  readonly entries: readonly GeneratedEntry[];
}

function shrinkTree(tree: GeneratedTree): GeneratedTree[] {
  if (tree.entries.length === 0) {
    return [];
  }
  const results: GeneratedTree[] = [];
  if (tree.entries.length > 1) {
    const mid = Math.floor(tree.entries.length / 2);
    results.push({ ...tree, entries: tree.entries.slice(0, mid) });
    results.push({ ...tree, entries: tree.entries.slice(mid) });
  }
  for (let i = 0; i < tree.entries.length; i += 1) {
    results.push({
      ...tree,
      entries: [...tree.entries.slice(0, i), ...tree.entries.slice(i + 1)],
    });
  }
  return results;
}

function generateEntrySpec(
  rng: Rng,
  index: number,
): { readonly relPath: string; readonly expectedServed: boolean; readonly stem: string } {
  const kind = rng.pick(["md", "nested-md", "companion", "hidden-file", "hidden-dir"] as const);
  const stem = `${rng.pick(SAFE_TOKENS)}-${index}`;
  if (kind === "md") {
    return { relPath: `${stem}.md`, expectedServed: true, stem };
  }
  if (kind === "nested-md") {
    const dirA = rng.pick(SAFE_TOKENS);
    const dirB = rng.bool(0.4) ? `${rng.pick(SAFE_TOKENS)}/` : "";
    return { relPath: `${dirA}/${dirB}${stem}.md`, expectedServed: true, stem };
  }
  if (kind === "companion") {
    const dir = rng.bool(0.6) ? `${rng.pick(["scripts", "assets", "meta"] as const)}/` : "";
    return { relPath: `${dir}${stem}${rng.pick(NON_MD_EXTS)}`, expectedServed: false, stem };
  }
  if (kind === "hidden-file") {
    const dir = rng.bool(0.5) ? `${rng.pick(SAFE_TOKENS)}/` : "";
    const ext = rng.bool(0.5) ? ".md" : rng.pick(NON_MD_EXTS);
    return { relPath: `${dir}.${stem}${ext}`, expectedServed: false, stem };
  }
  return { relPath: `.${rng.pick(SAFE_TOKENS)}/${stem}.md`, expectedServed: false, stem };
}

function generateSkillTree(rng: Rng): GeneratedTree {
  const skillName = `${rng.pick(SKILL_NAME_TOKENS)}-${rng.int(1, 99)}`;
  const count = rng.int(1, 14);
  const usedPaths = new Set<string>(["SKILL.md"]);
  const entries: GeneratedEntry[] = [];

  for (let i = 0; i < count; i += 1) {
    const { relPath, expectedServed, stem } = generateEntrySpec(rng, i);
    if (usedPaths.has(relPath)) {
      continue;
    }
    usedPaths.add(relPath);
    entries.push({
      relPath,
      content: expectedServed ? `# ${stem}\n\nLine ${rng.int(1, 1000)}.\n` : `ignored-${stem}\n`,
      expectedServed,
    });
  }
  return { skillName, entries };
}

describe("property-based security and hygiene guarantees for mcp-skills", () => {
  it("shrinker deterministically minimizes counterexamples for falsified predicates", () => {
    const failure = runProperty({
      seed: 0x51a7_0001,
      runs: 50,
      generate: (rng) => {
        const len = rng.int(4, 24);
        let s = "";
        for (let i = 0; i < len; i += 1) {
          s += rng.bool(0.25) ? "X" : "a";
        }
        return `${s}X`;
      },
      shrink: shrinkString,
      check: (value) => {
        assert.equal(value.includes("X"), false);
      },
    });
    assert.ok(failure !== undefined);
    assert.equal(failure.minimal, "X");
    assert.ok(failure.shrinks >= 1);
  });

  it("enforces path-segment validation and strict base-directory containment across generated inputs", () => {
    const baseDir = resolve(tmpdir(), "mcp-skills-containment-base");
    assertProperty({
      seed: 0x51a7_0002,
      runs: 400,
      generate: (rng) => {
        if (rng.bool(0.3)) {
          return `${rng.pick(SAFE_TOKENS)}-${rng.int(0, 999)}.md`;
        }
        const parts = rng.int(1, 3);
        let out = "";
        for (let i = 0; i < parts; i += 1) {
          out += rng.bool(0.65) ? rng.pick(TRAVERSAL_FRAGMENTS) : rng.pick(SAFE_TOKENS);
        }
        return out;
      },
      shrink: shrinkString,
      check: (segment) => {
        const hasForbidden =
          segment === "" ||
          segment === "." ||
          segment === ".." ||
          segment.includes("/") ||
          segment.includes("\\") ||
          segment.includes("\0") ||
          segment.includes("%") ||
          segment.includes(":") ||
          /\s/.test(segment);

        if (hasForbidden) {
          assert.equal(isSafeSegment(segment), false, `must reject ${JSON.stringify(segment)}`);
          assert.throws(() => resolveContainedPath(baseDir, segment), Refusal);
          return;
        }

        if (isSafeSegment(segment)) {
          const resolved = resolveContainedPath(baseDir, segment);
          const rel = relative(baseDir, resolved);
          assert.equal(rel, segment);
          assert.equal(isAbsolute(rel), false);
          assert.equal(rel.startsWith(`..${sep}`), false);
          assert.equal(rel, resolved.slice(baseDir.length + 1));
        } else {
          assert.throws(() => resolveContainedPath(baseDir, segment), Refusal);
        }
      },
    });
  });

  it("serves exactly non-hidden markdown files and safely ignores companions/hidden entries across generated trees", () => {
    assertProperty({
      seed: 0x51a7_0003,
      runs: 60,
      generate: generateSkillTree,
      shrink: shrinkTree,
      check: (tree) => {
        const root = mkdtempSync(join(tmpdir(), "mcp-skills-pbt-tree-"));
        try {
          const skillRoot = join(root, tree.skillName);
          const skillContent = makeSkillMd(tree.skillName);
          mkdirSync(skillRoot, { recursive: true });
          writeFileSync(join(skillRoot, "SKILL.md"), skillContent, "utf8");

          for (const entry of tree.entries) {
            const abs = join(skillRoot, ...entry.relPath.split("/"));
            mkdirSync(dirname(abs), { recursive: true });
            writeFileSync(abs, entry.content, "utf8");
          }

          const lines: string[] = [];
          const catalog = loadSkillCatalog(root, { log: (line) => lines.push(line) });
          assert.deepEqual(lines, []);
          assert.equal(catalog.skills.length, 1);

          const expectedUris = [
            `skill://${tree.skillName}/SKILL.md`,
            ...tree.entries
              .filter((entry) => entry.expectedServed)
              .map((entry) => `skill://${tree.skillName}/${entry.relPath}`),
          ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

          const actualUris = catalog.resources
            .map((resource) => resource.uri)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
          assert.deepEqual(actualUris, expectedUris);

          for (const entry of tree.entries) {
            const uri = `skill://${tree.skillName}/${entry.relPath}`;
            const read = catalog.read(uri);
            if (entry.expectedServed) {
              assert.ok(read !== undefined, `expected ${uri} to be readable`);
              assert.equal(read.text, entry.content);
              const digestEntry = catalog.skills[0]?.resources.find((r) => r.uri === uri);
              assert.equal(digestEntry?.digest, sha256(entry.content));
            } else {
              assert.equal(read, undefined, `ignored entry ${uri} must not be served`);
            }
          }
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      },
    });
  });

  it("always rejects symlinks (file, non-.md, hidden, subdirectory, top-level) without leaking external content", () => {
    const LINK_MODES = [
      "md-root",
      "md-nested",
      "non-md",
      "hidden-file",
      "nested-dir",
      "top-level-skill",
    ] as const;

    const plantSymlink = (
      skillsRoot: string,
      outsideFile: string,
      outsideDir: string,
      spec: {
        readonly mode: (typeof LINK_MODES)[number];
        readonly dirName: string;
        readonly linkStem: string;
      },
    ): void => {
      if (spec.mode === "top-level-skill") {
        symlinkSync(outsideDir, join(skillsRoot, "target-skill"));
        return;
      }
      const targetDir = join(skillsRoot, "target-skill");
      mkdirSync(targetDir, { recursive: true });
      writeFileSync(join(targetDir, "SKILL.md"), makeSkillMd("target-skill"), "utf8");
      const linkByMode: Record<
        Exclude<(typeof LINK_MODES)[number], "top-level-skill">,
        readonly [string, string]
      > = {
        "md-root": [join(targetDir, `${spec.linkStem}.md`), outsideFile],
        "md-nested": [join(targetDir, spec.dirName, `${spec.linkStem}.md`), outsideFile],
        "non-md": [join(targetDir, spec.dirName, `${spec.linkStem}.mjs`), outsideFile],
        "hidden-file": [join(targetDir, `.${spec.linkStem}.md`), outsideFile],
        "nested-dir": [join(targetDir, spec.linkStem), outsideDir],
      };
      const [linkPath, linkTarget] = linkByMode[spec.mode];
      mkdirSync(dirname(linkPath), { recursive: true });
      symlinkSync(linkTarget, linkPath);
    };

    assertProperty({
      seed: 0x51a7_0004,
      runs: 48,
      generate: (rng) => ({
        mode: rng.pick(LINK_MODES),
        dirName: rng.pick(SAFE_TOKENS),
        linkStem: `${rng.pick(SAFE_TOKENS)}-${rng.int(1, 99)}`,
        secret: `SECRET_CANARY_${rng.int(100_000, 999_999)}`,
      }),
      shrink: () => [],
      check: ({ mode, dirName, linkStem, secret }) => {
        const root = mkdtempSync(join(tmpdir(), "mcp-skills-pbt-symlink-"));
        try {
          const skillsRoot = join(root, "skills");
          const siblingDir = join(skillsRoot, "safe-sibling");
          mkdirSync(siblingDir, { recursive: true });
          writeFileSync(join(siblingDir, "SKILL.md"), makeSkillMd("safe-sibling"), "utf8");

          const outsideFile = join(root, "outside.md");
          writeFileSync(outsideFile, `${secret}\n`, "utf8");
          const outsideDir = join(root, "outside-dir");
          mkdirSync(outsideDir, { recursive: true });
          writeFileSync(
            join(outsideDir, "SKILL.md"),
            `${makeSkillMd("target-skill")}${secret}\n`,
            "utf8",
          );

          plantSymlink(skillsRoot, outsideFile, outsideDir, { mode, dirName, linkStem });

          const lines: string[] = [];
          const catalog = loadSkillCatalog(skillsRoot, { log: (line) => lines.push(line) });

          assert.deepEqual(
            catalog.skills.map((skill) => skill.frontmatter.name),
            ["safe-sibling"],
          );
          assert.equal(lines.length, 1);
          assert.ok(lines[0]?.includes("file-type"), lines[0]);
          assert.equal(lines[0]?.includes(secret), false, "logs must never leak symlink target");
          for (const resource of catalog.resources) {
            const content = catalog.read(resource.uri);
            assert.equal(content?.text.includes(secret), false);
          }
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      },
    });
  });

  it("refuses traversal, encoded escape, and Windows-separator URIs on read() and get()", () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-skills-pbt-uri-"));
    try {
      const alphaDir = join(root, "alpha-guide");
      const betaDir = join(root, "beta-tips");
      mkdirSync(join(alphaDir, "ref"), { recursive: true });
      mkdirSync(betaDir, { recursive: true });
      writeFileSync(join(alphaDir, "SKILL.md"), makeSkillMd("alpha-guide"), "utf8");
      writeFileSync(join(alphaDir, "ref", "notes.md"), "# Notes\n", "utf8");
      writeFileSync(join(betaDir, "SKILL.md"), makeSkillMd("beta-tips"), "utf8");

      const catalog = loadSkillCatalog(root);
      const validUris = new Set(catalog.resources.map((r) => r.uri));

      assertProperty({
        seed: 0x51a7_0005,
        runs: 250,
        generate: (rng) => {
          const attack = rng.pick([
            "skill://alpha-guide/../beta-tips/SKILL.md",
            "skill://alpha-guide/ref/../../beta-tips/SKILL.md",
            "skill://alpha-guide/%2e%2e/beta-tips/SKILL.md",
            "skill://alpha-guide/ref%2Fnotes.md",
            "skill://alpha-guide/ref%5cnotes.md",
            "skill://alpha-guide\\SKILL.md",
            "skill://alpha-guide\\ref\\notes.md",
            "skill://alpha-guide/SKILL.md\0.md",
            "skill://alpha-guide//SKILL.md",
            "SKILL://alpha-guide/SKILL.md",
            "file:///etc/passwd",
            "/etc/passwd",
            "C:\\Windows\\win.ini",
          ] as const);
          if (rng.bool(0.5)) {
            return attack;
          }
          const prefix = rng.pick(["skill://alpha-guide/", "skill://", ""] as const);
          return `${prefix}${rng.pick(TRAVERSAL_FRAGMENTS)}/${rng.pick(["SKILL.md", "notes.md"] as const)}`;
        },
        shrink: shrinkString,
        check: (uri) => {
          if (validUris.has(uri)) {
            return;
          }
          assert.equal(catalog.read(uri), undefined, `read(${JSON.stringify(uri)}) must fail`);
          assert.equal(catalog.get(uri), undefined, `get(${JSON.stringify(uri)}) must fail`);
        },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses unsafe on-disk filenames (Windows separators, encoded escapes, spaces) even on non-.md files", () => {
    const UNSAFE_ON_DISK = [
      "bad\\name.md",
      "bad\\script.mjs",
      "%2e%2e.md",
      "%2e%2e.txt",
      "two words.md",
      "two words.txt",
      "semi;colon.json",
    ] as const;

    assertProperty({
      seed: 0x51a7_0006,
      runs: 35,
      generate: (rng) => ({
        nested: rng.bool(0.5),
        dirName: rng.pick(SAFE_TOKENS),
        unsafeName: rng.pick(UNSAFE_ON_DISK),
      }),
      shrink: () => [],
      check: ({ nested, dirName, unsafeName }) => {
        const root = mkdtempSync(join(tmpdir(), "mcp-skills-pbt-disk-"));
        try {
          const safeDir = join(root, "alpha-guide");
          const targetDir = join(root, "gamma-notes");
          mkdirSync(safeDir, { recursive: true });
          mkdirSync(targetDir, { recursive: true });
          writeFileSync(join(safeDir, "SKILL.md"), makeSkillMd("alpha-guide"), "utf8");
          writeFileSync(join(targetDir, "SKILL.md"), makeSkillMd("gamma-notes"), "utf8");

          const badFile = nested
            ? join(targetDir, dirName, unsafeName)
            : join(targetDir, unsafeName);
          mkdirSync(dirname(badFile), { recursive: true });
          writeFileSync(badFile, "unsafe\n", "utf8");

          const lines: string[] = [];
          const catalog = loadSkillCatalog(root, { log: (line) => lines.push(line) });
          assert.deepEqual(
            catalog.skills.map((skill) => skill.frontmatter.name),
            ["alpha-guide"],
          );
          assert.equal(lines.length, 1);
          assert.ok(lines[0]?.includes("path-segment"), lines[0]);
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      },
    });
  });
});
