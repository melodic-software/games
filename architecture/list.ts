import { basename } from "node:path";

import { readCommandLine } from "./command-line.ts";
import { house, openRepository, type Repository, readJson } from "./repository.ts";

const help = `Lists every game, experiment and shared tool.

  npm run list
  npm run list -- --root <a private repository>
`;

type Row = readonly string[];

const table = (title: string, header: Row, rows: Row[]): string => {
  const lines = [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`);
  return `# ${title}\n\n${rows.length > 0 ? lines.join("\n") : "None yet."}\n`;
};

function listGames({ homes }: Repository): string {
  const rows = homes.flatMap(({ folder, kind, game, engine }) => {
    if (kind !== "game" || !game) {
      return [];
    }
    const places = game.places.map(({ kind: place, name }) => name ?? place).join(", ");
    return [[game.title, folder, game.summary, engine?.name ?? game.engine, places]];
  });
  return table("Games", ["Game", "Folder", "What you do", "Engine", "Play it in"], rows);
}

function listExperiments({ root, homes }: Repository): string {
  const rows = homes
    .filter(({ kind }) => kind === "experiment")
    .map(({ folder }) => {
      const { question, ending } = readJson(root, `${folder}/experiment.json`);
      const state = ending ? [ending.kind, ending.movedTo].filter(Boolean).join(": ") : "running";
      return [folder, question, state, ending?.verdict ?? "", ending?.lesson ?? ""];
    });
  const header = ["Experiment", "Question", "How it ended", "Verdict", "Lesson"];
  return table("Experiments", header, rows);
}

function listCapabilities({ root, homes, packages, capabilities }: Repository): string {
  const rows = capabilities.map((name) => {
    const { summary, useWhen, pieces } = readJson(root, `capabilities/${name}/capability.json`);
    const own = packages.filter(({ folder }) => folder.startsWith(`capabilities/${name}/`));
    const users = packages.filter(
      ({ folder, manifest }) =>
        homes.some((home) => home.folder === folder) &&
        own.some((one) => manifest["dependencies"]?.[one.name]),
    );
    const usedBy = users.map(({ folder }) => basename(folder)).join(", ");
    return [name, summary, useWhen.join("; "), Object.keys(pieces).join(", "), usedBy];
  });
  const header = ["Capability", "For", "Use it when", "Pieces", "Used by"];
  return table("Capabilities", header, rows);
}

const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
const repository = openRepository(values.root);
process.stdout.write(
  [listGames(repository), listExperiments(repository), listCapabilities(repository)].join("\n"),
);
