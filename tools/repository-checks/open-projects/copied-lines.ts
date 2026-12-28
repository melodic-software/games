import { isCode } from "../imports.ts";
import layout from "../layout.json" with { type: "json" };
import {
  type CodeFiles,
  homeFolders,
  house,
  isHandwritten,
  listFiles,
  readText,
} from "../repository.ts";

const { smallestCopy } = layout;
const otherCode = /\.(css|html|ps1|py|sh|wgsl|schema\.json)$/;
const isComment = /^(\/\/|\/?\*|#)/;

interface Run {
  readonly path: string;
  readonly lines: number[];
  readonly text: string;
}

function* runs(root: string, paths: string[]): Generator<Run> {
  for (const path of paths) {
    if (
      !(isCode(path) || otherCode.test(path)) ||
      !isHandwritten(path) ||
      homeFolders.starter.test(path)
    ) {
      continue;
    }
    const code = readText(root, path)
      .split("\n")
      .flatMap((raw, index) => {
        const text = raw.trim();
        return text && !isComment.test(text) ? [{ text, line: index + 1 }] : [];
      });
    for (let end = smallestCopy; end <= code.length; end += 1) {
      const part = code.slice(end - smallestCopy, end);
      yield {
        path,
        lines: part.map(({ line }) => line),
        text: part.map(({ text }) => text).join("\n"),
      };
    }
  }
}

export interface Copy {
  readonly path: string;
  readonly lines: number[];
  readonly from: string;
  readonly start: number;
}

function* amongOwn(own: Map<string, Run[]>): Generator<Copy> {
  for (const places of own.values()) {
    const [first] = places;
    const second = places.find(({ path }) => path !== first?.path);
    if (first && second) {
      for (const { path, lines } of places) {
        const other = first.path === path ? second : first;
        yield { path, lines, from: other.path, start: other.lines[0] ?? 1 };
      }
    }
  }
}

function* ofPublic(own: Map<string, Run[]>): Generator<Copy> {
  for (const run of runs(house, listFiles(house))) {
    for (const { path, lines } of own.get(run.text) ?? []) {
      yield { path, lines, from: `public ${run.path}`, start: run.lines[0] ?? 1 };
    }
    own.delete(run.text);
  }
}

/** Short lines can add up to a whole copy without reaching the token limit of jscpd. */
export function* copiedLines({ root, files, everyoneCanRead }: CodeFiles): Generator<Copy> {
  const own = Map.groupBy(runs(root, files), ({ text }) => text);
  yield* amongOwn(own);
  if (!everyoneCanRead) {
    yield* ofPublic(own);
  }
}
