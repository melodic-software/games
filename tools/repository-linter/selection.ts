import { askGit } from "./run.ts";

const suffixOfRecord = ".license";

export class Selection {
  static readonly everything = new Selection();
  static readonly everythingInIndex = new Selection(undefined, { isIndexOnly: true });
  readonly isIndexOnly: boolean;
  readonly #paths: ReadonlySet<string> | undefined;

  constructor(paths?: readonly string[], { isIndexOnly = paths !== undefined } = {}) {
    this.#paths = paths && new Set(paths);
    this.isIndexOnly = isIndexOnly;
  }

  includes(path: string): boolean {
    if (this.#paths === undefined) {
      return true;
    }
    const isRecord = path.endsWith(suffixOfRecord);
    const partner = isRecord ? path.slice(0, -suffixOfRecord.length) : `${path}${suffixOfRecord}`;
    return this.#paths.has(path) || this.#paths.has(partner);
  }

  includesSome(isMeant: (path: string) => boolean): boolean {
    return this.#paths ? [...this.#paths].some(isMeant) : true;
  }

  includesPartOf(folder: string): boolean {
    return this.includesSome((path) => path.startsWith(`${folder}/`));
  }
}

interface Staged {
  readonly paths: readonly string[];
  readonly differOnDisk: readonly string[];
}

export const isInIndex = (root: string, path: string): boolean =>
  askGit(root, "ls-files", "--cached", "--", path) !== "";

const startOfPath = 3;

export function readStaged(root: string): Staged {
  const lines = askGit(root, "status", "-z", "--untracked-files=no", "--no-renames").split("\0");
  const pathsOf = (state: RegExp): string[] =>
    lines.filter((line) => state.test(line)).map((line) => line.slice(startOfPath));
  return { paths: pathsOf(/^\S/), differOnDisk: pathsOf(/^.\S/) };
}
