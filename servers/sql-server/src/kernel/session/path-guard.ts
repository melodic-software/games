import { isAbsolute, relative, sep, win32 } from "node:path";

const FOLDS_CASE = process.platform === "win32" || process.platform === "darwin";

const foldPath = (path: string): string => (FOLDS_CASE ? path.toLowerCase() : path);

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? (error as { readonly code?: unknown }).code
    : undefined;

export interface PathStats {
  readonly uid: number;
  readonly mode: number;
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
}

export interface PathGuardFs {
  realpath(path: string): Promise<string>;
  mkdir(path: string, options: { readonly mode: number }): Promise<unknown>;
  lstat(path: string): Promise<PathStats>;
}

export function isInside(child: string, dir: string): boolean {
  const rel = relative(dir, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export const ownedPrivately = (stats: Pick<PathStats, "uid" | "mode">): boolean =>
  process.platform === "win32" || (stats.uid === process.getuid?.() && (stats.mode & 0o077) === 0);

export class PathRefusal extends Error {
  readonly causeClass: string;

  constructor(causeClass: string, cause?: unknown) {
    super(causeClass, cause === undefined ? undefined : { cause });
    this.causeClass = causeClass;
  }
}

export async function assertOutsideRoots(
  fs: Pick<PathGuardFs, "realpath">,
  dir: string,
  roots: readonly string[],
): Promise<void> {
  const resolved = async (path: string): Promise<string> => {
    try {
      return foldPath(await fs.realpath(path));
    } catch (error) {
      throw new PathRefusal("unresolvable path", error);
    }
  };
  const real = await resolved(dir);
  for (const root of roots) {
    if (isInside(real, await resolved(root))) {
      throw new PathRefusal("inside a refused root");
    }
  }
}

export async function ensurePrivateDir(
  fs: Pick<PathGuardFs, "mkdir" | "lstat">,
  path: string,
): Promise<boolean> {
  const created = await fs.mkdir(path, { mode: 0o700 }).then(
    () => true,
    (error: unknown) => {
      if (errorCode(error) === "EEXIST") {
        return false;
      }
      throw error;
    },
  );
  const stats = await fs.lstat(path);
  if (stats.isSymbolicLink()) {
    throw new PathRefusal("symbolic link");
  }
  if (!stats.isDirectory() || !ownedPrivately(stats)) {
    const cause = new Error(`${path} is not a directory only this user can reach`);
    throw new PathRefusal("protect failed", cause);
  }
  return created;
}

export async function assertNotLink(fs: Pick<PathGuardFs, "lstat">, path: string): Promise<void> {
  const stats = await fs.lstat(path).catch((error: unknown) => {
    if (errorCode(error) === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  if (stats?.isSymbolicLink()) {
    throw new PathRefusal("symbolic link");
  }
}

export const isRootedWindowsPath = (target: string): boolean =>
  win32.isAbsolute(target) && !/^[\\/](?![\\/])/.test(target);

export function system32Path(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const name = Object.keys(env).find((key) => key.toUpperCase() === "SYSTEMROOT");
  const root = name === undefined ? undefined : env[name];
  return typeof root === "string" && isRootedWindowsPath(root)
    ? win32.join(root, "System32")
    : undefined;
}
