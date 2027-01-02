import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Store {
  readonly folder: string;
  readonly socket: string;
  readonly log: string;
  readonly notes: string;
}
const nameOfAbout = "about.txt";
const lettersOfHash = 16;
const privateFolder = 0o700;

export const storeIn = (folder: string): Store => ({
  folder,
  socket: join(folder, "socket"),
  log: join(folder, "feedback.sqlite"),
  notes: join(folder, "errors.txt"),
});

const allStores = (): string =>
  join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "screen-feedback");

/** Without what a hook of Git says about its own repository. */
export const environmentForGit = (): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));

function rootOf(folder: string): string {
  const start = realpathSync(folder);
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: start,
      env: environmentForGit(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\r?\n$/, "");
    return root === "" ? start : realpathSync(root);
  } catch {
    return start;
  }
}

export function findStore(callerFolder: string): Store {
  const hash = createHash("sha256").update(rootOf(callerFolder)).digest("hex");
  return storeIn(join(allStores(), hash.slice(0, lettersOfHash)));
}

export function makeStore({ folder }: Store, callerFolder: string): void {
  mkdirSync(folder, { recursive: true, mode: privateFolder });
  const about = join(folder, nameOfAbout);
  if (!existsSync(about)) {
    writeFileSync(about, rootOf(callerFolder));
  }
}

export function workingCopyOf({ folder }: Store, callerFolder: string): string {
  const about = join(folder, nameOfAbout);
  return existsSync(about) ? readFileSync(about, "utf8") : rootOf(callerFolder);
}

export function knownStores(): { readonly store: Store; readonly about: string }[] {
  if (!existsSync(allStores())) {
    return [];
  }
  return readdirSync(allStores()).flatMap((name) => {
    const store = storeIn(join(allStores(), name));
    const about = join(store.folder, nameOfAbout);
    return existsSync(about) ? [{ store, about: readFileSync(about, "utf8") }] : [];
  });
}
