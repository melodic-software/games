import { askGit } from "./run.ts";

const suffixOfRecord = ".license";

export class Selection {
  static readonly everything = new Selection();
  readonly #paths: ReadonlySet<string> | undefined;

  constructor(paths?: readonly string[]) {
    this.#paths = paths && new Set(paths);
  }

  get isEverything(): boolean {
    return this.#paths === undefined;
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

const startOfPath = 3;

export function readStaged(root: string): Staged {
  const staged = askGit(root, "status", "-z", "--untracked-files=no", "--no-renames")
    .split("\0")
    .filter((line) => /^\S/.test(line));
  const pathOf = (line: string): string => line.slice(startOfPath);
  return {
    paths: staged.map(pathOf),
    differOnDisk: staged.filter((line) => /^.\S/.test(line)).map(pathOf),
  };
}
