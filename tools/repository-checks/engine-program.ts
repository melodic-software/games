import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { house, openRepository, readEngines } from "./repository.ts";
import { run } from "./run.ts";

const computer = `${process.platform}-${process.arch}`;
const settingFor = (engine: string): string =>
  `ENGINE_${engine.toUpperCase().replaceAll("-", "_")}`;
/** What it takes to find an engine. */
export interface Needs {
  readonly engine: string;
  readonly engineVersion?: string | undefined;
}

const homeOf = ({ engine, engineVersion }: Needs): string =>
  join(house, ".work/engines", `${engine}-${engineVersion}`);

const downloadFor = ({ engine, engineVersion }: Needs) =>
  readEngines().get(engine)?.downloads?.[engineVersion ?? ""]?.[computer];

export type Found = { readonly program: string } | { readonly missing: string };

/** Where this computer keeps the engine a game needs, or what to do about it. */
export function findProgram(game: Needs): Found {
  const { engine, engineVersion } = game;
  const download = downloadFor(game);
  const setting = settingFor(engine);
  const own = process.env[setting];
  const program = own ?? (download ? join(homeOf(game), download.program) : "");
  if (!program || !existsSync(program)) {
    const advice = download ? "run npm run engines, or" : "install it, and";
    return {
      missing: `${engine} ${engineVersion} is not on this computer: ${advice} put its place in ${setting}`,
    };
  }
  const [, ...parameters] = readEngines().get(engine)?.versionCheck ?? [];
  if (parameters.length > 0) {
    const said = run(program, parameters, { cwd: house, seconds: 60 }).output.trim();
    if (!said.startsWith(engineVersion ?? "")) {
      return {
        missing: `it needs ${engine} ${engineVersion}, and ${setting} starts ${said || "something else"}`,
      };
    }
  }
  return { program };
}

async function fetchEngine(game: Needs): Promise<string> {
  const name = `${game.engine} ${game.engineVersion}`;
  const download = downloadFor(game);
  if (!download) {
    return `${name}: no download is known for ${computer}`;
  }
  const home = homeOf(game);
  if (existsSync(join(home, download.program))) {
    return `${name}: ready`;
  }
  const response = await fetch(download.address);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha512").update(bytes).digest("hex") !== download.sha512) {
    throw new Error(`${download.address} is not the file we expect. Nothing was kept.`);
  }
  keepEngine(bytes, download, home);
  return `${name}: downloaded`;
}

interface Download {
  readonly address: string;
  readonly program: string;
}

const mayBeRunByAll = 0o755;

/** The folder gets its name last, so an engine that was only partly unpacked never looks ready. */
export function keepEngine(bytes: Buffer, { address, program }: Download, home: string): void {
  const unfinished = `${home}.unfinished`;
  rmSync(unfinished, { recursive: true, force: true });
  mkdirSync(unfinished, { recursive: true });
  const archive = join(unfinished, basename(new URL(address).pathname));
  writeFileSync(archive, bytes);
  unpack(archive, unfinished, join(unfinished, program));
  chmodSync(join(unfinished, program), mayBeRunByAll);
  rmSync(home, { recursive: true, force: true });
  renameSync(unfinished, home);
}

/** Some engines come as an archive, others as the program itself. */
function unpack(archive: string, home: string, program: string): void {
  if (!/\.(zip|t?gz|t?xz|tar|bz2)$/.test(archive)) {
    renameSync(archive, program);
    return;
  }
  const [tool, words] =
    archive.endsWith(".zip") && process.platform === "linux"
      ? ["unzip", ["-q", archive, "-d", home]]
      : ["tar", ["-xf", archive, "-C", home]];
  const { status, errors } = run(tool, words, { cwd: home });
  if (status !== 0) {
    throw new Error(`${tool} could not unpack ${archive}: ${errors}`);
  }
  rmSync(archive);
}

if (import.meta.main) {
  const games = openRepository(house).homes.flatMap(({ game }) =>
    game?.engineVersion ? [game] : [],
  );
  const needed = new Map(games.map((game) => [`${game.engine} ${game.engineVersion}`, game]));
  for (const game of needed.values()) {
    process.stdout.write(`${await fetchEngine(game)}\n`);
  }
}
