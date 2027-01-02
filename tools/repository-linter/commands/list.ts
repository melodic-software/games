import { basename } from "node:path";

import { readCommandLine } from "../command-line.ts";
import { house, openRepository, type Repository, readModuleManifest } from "../repository.ts";
import { realUsers } from "../rules/uses.ts";

const help = `Lists every module: each library and tool.

  npm run list
`;

type Row = readonly string[];

const table = (title: string, header: Row, rows: Row[]): string => {
  const lines = [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`);
  return `# ${title}\n\n${rows.length > 0 ? lines.join("\n") : "None yet."}\n`;
};

const usersThatProveIt = 2;

function listModules(repository: Repository): string {
  const rows = repository.modules.map((name) => {
    const { summary, useWhen, targets, provenBy } = readModuleManifest(repository.root, name);
    const users = realUsers(repository, name);
    const usedBy = [...users, users.length < usersThatProveIt && provenBy]
      .filter(Boolean)
      .join(", ");
    return [basename(name), summary, useWhen.join("; "), Object.keys(targets).join(", "), usedBy];
  });
  const header = ["Module", "For", "Use it when", "Targets", "Used by"];
  return table("Modules", header, rows);
}

readCommandLine({}, help);
const repository = openRepository(house);
process.stdout.write(listModules(repository));
