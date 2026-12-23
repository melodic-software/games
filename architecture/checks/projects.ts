import type { Engine } from "../engine.ts";
import type { Report } from "../report.ts";
import { filesIn, type Home, matches, type Repository, readJson, readText } from "../repository.ts";
import { isOnThisComputer, run } from "../run.ts";

export function checkProjects(repository: Repository, report: Report): void {
  for (const [id, engine] of repository.engines) {
    if (engine.open.length === 0 && engine.notChecked.length === 0) {
      report.refuse(
        `architecture/engines/${id}/engine.json`,
        "opens nothing and says nothing about it, so its games would pass unseen",
        'Add a command to "open", or say in "notChecked" what nobody has proven',
      );
    }
  }
  for (const home of repository.homes) {
    if (home.game && !home.engine) {
      report.refuse(
        `${home.folder}/game.json`,
        `names an engine nobody has added: "${home.game.engine}". Known: ${[...repository.engines.keys()].join(", ")}`,
        `Correct the name, write "none" if it has no engine, or add architecture/engines/${home.game.engine}/ by copying the folder of another engine`,
      );
    }
    checkOtherEngines(repository, home, report);
    if (home.engine) {
      checkProjectFile(repository, home, report);
      checkStart(repository, home, report);
      checkLeftovers(repository, { folder: home.folder, engine: home.engine }, report);
    }
  }
  for (const { folder, host } of repository.pieces) {
    const engine = repository.engines.get(host);
    if (engine) {
      checkLeftovers(repository, { folder, engine }, report);
    }
  }
}

const projectFiles = (repository: Repository, folder: string, engine: Engine): string[] =>
  filesIn(repository, folder).filter((path) =>
    matches(path.slice(folder.length + 1), [engine.project.file]),
  );

function checkOtherEngines(repository: Repository, home: Home, report: Report): void {
  for (const [id, engine] of repository.engines) {
    if (!engine.project.provesEngine) {
      continue;
    }
    const own = id === home.game?.engine ? projectFiles(repository, home.folder, engine) : [];
    const other = filesIn(repository, home.folder).find(
      (path) => !own.includes(path) && matches(path, [`**/${engine.project.file}`]),
    );
    if (other) {
      report.refuse(
        other,
        `is a ${engine.name} project, but ${home.game ? `game.json says "${home.game.engine}"` : "there is no game.json"}`,
        `Keep one project in one folder, and write "engine": "${id}" in its game.json so that its checks run`,
      );
    }
  }
}

function checkProjectFile(repository: Repository, home: Home, report: Report): void {
  const { folder, game, engine } = home;
  if (!game || !engine) {
    return;
  }
  const { project, name } = engine;
  const [file, second] = projectFiles(repository, folder, engine);
  if (!file) {
    report.refuse(
      folder,
      `has no ${project.file}, and a ${name} game cannot be opened without it`,
      "Commit that file, or start again with npm run new",
    );
    return;
  }
  if (second) {
    report.refuse(second, `is a second project beside ${file}`, "Keep one project in one folder");
  }
  const text = readText(repository.root, file);
  const healthy = new RegExp(project.mustMatch, "m").exec(text);
  if (!healthy || (project.isJson && !isJson(text))) {
    report.refuse(
      file,
      `is broken: ${name} would not know what to do with it`,
      `Bring back the last good version, or let ${name} write it again. It needs a line like: ${project.example}`,
    );
    return;
  }
  const [, version] = healthy;
  if (version && game.engineVersion !== version && !game.engineVersion?.startsWith(`${version}.`)) {
    report.refuse(
      `${folder}/game.json`,
      `says engine version ${game.engineVersion ?? "nothing"}, but ${file} says ${version}`,
      `Write the exact version the game was last opened with in "engineVersion"`,
    );
  }
}

function checkStart({ root, files }: Repository, { folder, game }: Home, report: Report): void {
  const [program, word, script = word] = game?.start ?? [];
  const manifest = `${folder}/package.json`;
  const scripts = files.includes(manifest) ? readJson(root, manifest).scripts : {};
  if (program === "npm" && !scripts?.[script ?? ""]) {
    report.refuse(
      `${folder}/game.json`,
      `starts with "npm run ${script}", and its package.json has no such script`,
      `Add the script, or correct "start"`,
    );
  } else if (program !== "{program}" && !isOnThisComputer(program ?? "")) {
    report.cannotCheck(folder, `Whether it starts. "${program}" is not on this computer`);
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

interface Place {
  readonly folder: string;
  readonly engine: Engine;
}

function checkLeftovers(repository: Repository, { folder, engine }: Place, report: Report): void {
  const files = filesIn(repository, folder).map((path) =>
    path.slice(folder.length + 1).toLowerCase(),
  );
  for (const leftover of engine.leftovers) {
    const count = files.filter((path) => matches(path, [`${leftover.toLowerCase()}**`])).length;
    if (count > 0) {
      report.refuse(
        `${folder}/${leftover}`,
        `holds ${count} files that ${engine.name} makes again by itself`,
        `Run: git rm -r --cached "${folder}/${leftover}", and keep that folder in ${folder}/.gitignore`,
      );
    }
  }
  if (engine.leftovers.length === 0) {
    return;
  }
  const probes = engine.leftovers.map((leftover) => `${folder}/${leftover}probe`);
  const { output } = run("git", ["check-ignore", "--no-index", "--", ...probes], {
    cwd: repository.root,
  });
  const ignored = new Set(output.split("\n"));
  const missing = engine.leftovers.filter((_leftover, index) => !ignored.has(probes[index] ?? ""));
  if (missing.length > 0) {
    report.refuse(
      `${folder}/.gitignore`,
      `does not keep out what ${engine.name} makes again: ${missing.join(", ")}`,
      "Copy .gitignore from the engine's starter in architecture/engines",
    );
  }
}
