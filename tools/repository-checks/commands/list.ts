import { basename } from "node:path";

import { realUsers } from "../checks/uses.ts";
import { readCommandLine } from "../command-line.ts";
import { house, openRepository, type Repository, readCapability } from "../repository.ts";

const help = `Lists every library and tool.

  npm run list
  npm run list -- --root <a private repository>
`;

type Row = readonly string[];

const table = (title: string, header: Row, rows: Row[]): string => {
  const lines = [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`);
  return `# ${title}\n\n${rows.length > 0 ? lines.join("\n") : "None yet."}\n`;
};

const usersThatProveIt = 2;

function listCapabilities(repository: Repository): string {
  const rows = repository.capabilities.map((name) => {
    const { summary, useWhen, pieces, provenBy } = readCapability(repository.root, name);
    const users = realUsers(repository, name);
    const usedBy = [...users, users.length < usersThatProveIt && provenBy]
      .filter(Boolean)
      .join(", ");
    return [basename(name), summary, useWhen.join("; "), Object.keys(pieces).join(", "), usedBy];
  });
  const header = ["Capability", "For", "Use it when", "Pieces", "Used by"];
  return table("Capabilities", header, rows);
}

const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
const repository = openRepository(values.root);
process.stdout.write(listCapabilities(repository));
