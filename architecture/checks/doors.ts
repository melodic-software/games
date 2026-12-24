import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  lineOf,
  type Package,
  type Piece,
  type Repository,
  readText,
  scope,
} from "../repository.ts";

const library = "./index.ts";
const findsFolderOfPackage =
  /\bdirname\(\s*(?:fileURLToPath\(\s*)?(?:import\.meta|require)\.resolve\(/;

/** A part is used through its door alone, so what lies behind it can change. Node and the compiler hold a door that is written down. */
export function checkDoors(repository: Repository, report: Report): void {
  for (const piece of repository.pieces) {
    const own = repository.packages.find(({ folder }) => folder === piece.folder);
    if (own && !repository.engines.has(piece.host)) {
      checkDoor(repository, { piece, own }, report);
    }
  }
  for (const { folder } of [...repository.homes, ...repository.pieces]) {
    checkBackDoors(repository, folder, report);
  }
}

const nameOfPiece = ({ capability, host }: Piece): string =>
  `${scope}${capability}${host === "typescript" ? "" : `-${host}`}`;

function checkDoor(
  { packages }: Repository,
  { piece, own }: { piece: Piece; own: Package },
  report: Report,
): void {
  const path = `${piece.folder}/package.json`;
  const name = nameOfPiece(piece);
  const door: unknown = own.manifest["exports"];
  const main = typeof door === "string" ? door : own.manifest["exports"]?.["."];
  if (own.name !== name) {
    report.refuse(path, `has the name ${own.name}`, `Write "name": "${name}", as every part does`);
  }
  if (piece.host !== "command" && main !== library) {
    report.refuse(
      path,
      "has another door than the rest, or none",
      `Write "exports": "${library}", and offer there what others may use`,
    );
  }
  const user = packages.find(
    ({ folder, manifest }) =>
      folder !== own.folder &&
      (manifest["dependencies"]?.[name] ?? manifest["devDependencies"]?.[name]),
  );
  if (!door && user) {
    report.refuse(
      path,
      `is used by ${user.folder}, and has no door, so every file in it can be imported`,
      'Name the files that others may use in "exports"',
    );
  }
}

function checkBackDoors(repository: Repository, folder: string, report: Report): void {
  for (const path of filesIn(repository, folder)) {
    const text = isText(repository.root, path) ? readText(repository.root, path) : "";
    const found = text.includes(`"${scope}`) ? findsFolderOfPackage.exec(text) : undefined;
    if (found) {
      report.refuse(
        `${path}:${lineOf(text, found.index)}`,
        "looks for the folder of a part, to read what lies behind its door",
        'Let that part offer what you need, in its index.ts or as one more file in its "exports"',
      );
    }
  }
}
