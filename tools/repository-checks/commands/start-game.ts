import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { exitCodes, readCommandLine } from "../command-line.ts";
import { findProgram } from "../engine-program.ts";
import { type Game, house, readJson } from "../repository.ts";

const help = "Starts a game.\n\n  npm start -- games/<name>\n\nnpm run list shows them all.\n";
const { values, positionals } = readCommandLine({ root: { type: "string", default: house } }, help);
const cwd = resolve(values.root, positionals[0] ?? "");

function startGame(): number {
  if (!positionals[0] || !existsSync(join(cwd, "game.json"))) {
    process.stderr.write(help);
    return exitCodes.wrongRequest;
  }
  const game: Game = readJson(cwd, "game.json");
  const needsEngine = game.start.some((word) => word.includes("{program}"));
  const found = needsEngine ? findProgram(game) : { program: "" };
  if ("missing" in found) {
    process.stderr.write(`Cannot start it: ${found.missing}.\n`);
    return exitCodes.missingHere;
  }
  const [program = "", ...parameters] = game.start.map((word) =>
    word.replace("{program}", found.program),
  );
  const { status, error } = spawnSync(program, parameters, { cwd, stdio: "inherit" });
  if (error) {
    process.stderr.write(`Cannot start it: ${error.message}.\n`);
  }
  return status ?? exitCodes.missingHere;
}

process.exitCode = startGame();
