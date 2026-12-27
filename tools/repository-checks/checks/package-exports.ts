import { basename } from "node:path";

import { isCode } from "../imports.ts";
import layout from "../layout.json" with { type: "json" };
import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  isWholeCapability,
  lineOf,
  type Package,
  type Piece,
  type Repository,
  readText,
  scope,
} from "../repository.ts";

const library = "./index.ts";
const doorsOfWhole = layout.foldersOfPackages.map((folder) => `./${folder}/index.ts`);
const findsFolderOfPackage =
  /\bdirname\(\s*(?:fileURLToPath\(\s*)?(?:import\.meta|require)\.resolve\(/;

/** A part is used through its door alone, so what lies behind it can change. Node and the compiler hold a door that is written down. */
export function checkDoors(repository: Repository, report: Report): void {
  for (const piece of repository.pieces) {
    const own = repository.packages.find(({ folder }) => folder === piece.folder);
    if (own && !piece.engine) {
      checkDoor(repository, { piece, own }, report);
    }
  }
  for (const { folder } of [...repository.homes, ...repository.pieces]) {
    checkBackDoors(repository, folder, report);
  }
}

const nameOfPiece = ({ folder, capability, host }: Piece): string =>
  `${scope}${basename(capability)}${host === "typescript" || isWholeCapability(folder) ? "" : `-${host}`}`;

function checkDoor(
  repository: Repository,
  { piece, own }: { piece: Piece; own: Package },
  report: Report,
): void {
  const { packages } = repository;
  const path = `${piece.folder}/package.json`;
  const name = nameOfPiece(piece);
  const door: unknown = own.manifest["exports"];
  const main = typeof door === "string" ? door : own.manifest["exports"]?.["."];
  if (own.name !== name) {
    report.refuse(path, `has the name ${own.name}`, `Write "name": "${name}", as every part does`);
  }
  const doors = isWholeCapability(piece.folder) ? doorsOfWhole : [library];
  if (piece.host !== "command" && !doors.some((one) => one === main)) {
    report.refuse(
      path,
      "has another door than the rest, or none",
      `Write "exports": "${doors.join('" or "')}", and offer there what others may use`,
    );
  }
  const inside = codeBehindStar(repository, own);
  if (inside) {
    report.refuse(
      path,
      `has a star in its door, so ${inside} can be imported, and so can any code that comes later`,
      'Name each file of code that others may use in "exports". A star is for files such as pictures',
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

function codeBehindStar(repository: Repository, { folder, manifest }: Package): string | undefined {
  const stars = addressesIn(manifest["exports"])
    .filter((address) => address.includes("*"))
    .map((address) => new RegExp(`^${address.split("*").map(RegExp.escape).join(".*")}$`));
  return filesIn(repository, folder)
    .filter(isCode)
    .map((path) => `.${path.slice(folder.length)}`)
    .find((path) => stars.some((star) => star.test(path)));
}

const addressesIn = (door: unknown): string[] =>
  typeof door === "string" ? [door] : Object.values(door ?? {}).flatMap(addressesIn);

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
