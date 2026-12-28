import { existsSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { bannedWord } from "../checks/layout.ts";
import { exitCodes, readCommandLine } from "../command-line.ts";
import { generate } from "../generate.ts";
import { house, isPublic, readEngines } from "../repository.ts";
import { run } from "../run.ts";
import { hasStarter, makeGame, preparePrivateRepository } from "./make-game.ts";

const engines = [...readEngines().keys()].filter(hasStarter);
const help = `Starts a game, or an experiment with one question.

  npm run new -- games/<name> --engine <engine> --may-be-sold no
  npm run new -- experiments/<name> --engine <engine> --may-be-sold no \\
    --question "..." --measure "..." --stop-rule "..."
  npm run new -- games/<name> --engine <engine> --may-be-sold yes --root ../<name>

For a private game, run git init ../<name> first, then check it with npm run check -- --root ../<name> (a fresh private repository has no hooks or CI yet).
Engines with a starter: ${engines.join(", ")}
For anything else, make the folder yourself. games/game.schema.json says what goes into its game.json.
`;

const { values, positionals } = readCommandLine(
  {
    engine: { type: "string", default: "" },
    "may-be-sold": { type: "string", default: "" },
    question: { type: "string", default: "" },
    measure: { type: "string", default: "" },
    "stop-rule": { type: "string", default: "" },
    root: { type: "string", default: house },
  },
  help,
);

/** A private game needs a repository of its own, or it would be pushed together with this one. */
function whatIsWrongWithRoot(root: string): string | undefined {
  const { output } = run("git", ["rev-parse", "--show-toplevel"], { cwd: root });
  if (!existsSync(root) || realpathSync(root) !== output.trim()) {
    return `${values.root} is no repository of its own. Make one with: git init ${values.root}\n`;
  }
  if (realpathSync(root) !== house && isPublic(root)) {
    return `${values.root} is inside this repository or a copy of it, so everybody could read it.\nMake a private repository beside this one: git init ../<name>\n`;
  }
  return undefined;
}

function whatIsWrongWithName(root: string, folder: string): string | undefined {
  if (!/^(games|experiments)\/[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(folder)) {
    return help;
  }
  const word = bannedWord(basename(folder));
  if (word) {
    return `A name with "${word}" hides two ideas. Name it after the one thing it is about.\n`;
  }
  return existsSync(join(root, folder)) ? `${folder} already exists.\n` : undefined;
}

function refusal(root: string, folder: string): string | undefined {
  const { question, measure, "stop-rule": stopRule, "may-be-sold": mayBeSold, engine } = values;
  const wrong = whatIsWrongWithRoot(root) ?? whatIsWrongWithName(root, folder);
  if (wrong) {
    return wrong;
  }
  if (!engines.includes(engine)) {
    return `Say which engine with --engine. There is a starter for: ${engines.join(", ")}\n`;
  }
  if (!["yes", "no"].includes(mayBeSold)) {
    return "Say --may-be-sold no, or --may-be-sold yes. Not sure counts as yes: a public copy can never be called back.\n";
  }
  if (mayBeSold === "yes" && isPublic(root)) {
    return "Everybody can read this repository, so a game that may be sold cannot start here.\nMake a private repository beside this one with: git init ../<name>\nThen add: --root ../<name>. See README.md\n";
  }
  if (folder.startsWith("experiments/") && !(question && measure && stopRule)) {
    return "An experiment needs --question, --measure and --stop-rule before it starts.\n";
  }
  return undefined;
}

async function start(): Promise<void> {
  const root = resolve(values.root);
  const [folder = ""] = positionals;
  const problem = refusal(root, folder);
  if (problem) {
    process.stderr.write(problem);
    process.exitCode = exitCodes.wrongRequest;
    return;
  }
  const isPrivate = !isPublic(root);
  if (isPrivate) {
    preparePrivateRepository(root);
  }
  const { question, measure, "stop-rule": stopRule, engine } = values;
  const isExperiment = folder.startsWith("experiments/");
  makeGame(root, {
    folder,
    engine,
    mayBeSold: values["may-be-sold"] === "yes",
    experiment: isExperiment ? { question, measure, stopRule } : undefined,
  });
  await generate(root);
  const install = existsSync(join(root, folder, "package.json"))
    ? `\n  npm install${isPrivate ? ` --prefix ${values.root}` : ""}`
    : "";
  const where = isPrivate ? ` --root ${values.root}` : "";
  const gaps = readEngines().get(engine)?.notChecked ?? [];
  const notChecked = [...gaps, ...(isPrivate ? [`Whether only you can read ${values.root}`] : [])];
  process.stdout.write(
    `Made ${folder}. Next:${install}\n  npm start -- ${folder}${where}\n  npm run check${where ? ` --${where}` : ""}\n${notChecked.map((gap) => `\nNOT CHECKED: ${gap}.`).join("")}\n`,
  );
}

await start();
