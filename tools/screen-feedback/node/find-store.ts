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
import { dirname, join } from "node:path";

/** The folder that keeps what was said about one working copy. */
export interface Store {
  readonly folder: string;
  readonly socket: string;
  readonly facts: string;
  readonly notes: string;
}
const nameOfAbout = "about.txt";
const lettersOfHash = 16;
const privateFolder = 0o700;

export const storeIn = (folder: string): Store => ({
  folder,
  socket: join(folder, "socket"),
  facts: join(folder, "feedback.sqlite"),
  notes: join(folder, "errors.txt"),
});

const allStores = (): string =>
  join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "screen-feedback");

function rootOf(folder: string): string {
  const start = realpathSync(folder);
  for (let at = start; ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) {
      return at;
    }
    if (dirname(at) === at) {
      return start;
    }
  }
}

/** One for each working copy, whichever of its folders the command was given in. */
export function findStore(callerFolder: string): Store {
  const hash = createHash("sha256").update(rootOf(callerFolder)).digest("hex");
  return storeIn(join(allStores(), hash.slice(0, lettersOfHash)));
}

/** Makes the folder, and writes down which working copy it is about. */
export function makeStore({ folder }: Store, callerFolder: string): void {
  mkdirSync(folder, { recursive: true, mode: privateFolder });
  const about = join(folder, nameOfAbout);
  if (!existsSync(about)) {
    writeFileSync(about, rootOf(callerFolder));
  }
}

/** Where the working copy is that a store is about. */
export function workingCopyOf({ folder }: Store, callerFolder: string): string {
  const about = join(folder, nameOfAbout);
  return existsSync(about) ? readFileSync(about, "utf8") : rootOf(callerFolder);
}

export function knownStores(): {
  readonly store: Store;
  readonly about: string;
}[] {
  if (!existsSync(allStores())) {
    return [];
  }
  return readdirSync(allStores()).flatMap((name) => {
    const store = storeIn(join(allStores(), name));
    const about = join(store.folder, nameOfAbout);
    return existsSync(about) ? [{ store, about: readFileSync(about, "utf8") }] : [];
  });
}
