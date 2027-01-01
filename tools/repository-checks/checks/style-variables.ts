import type { Report } from "../report.ts";
import {
  type CodeFiles,
  isOthersCode,
  matches,
  packageFolderOf,
  readJson,
  readText,
  testFiles,
} from "../repository.ts";
import { type KnownVariables, type StyleSource, undeclaredVariables } from "../style-variables.ts";

const styleFiles = ["{libraries,tools}/*/**/*.{css,html,ts}"];
const designSystem = "libraries/design-system";
const colorFile = `${designSystem}/browser/theme/colors.json`;

export function readStyles({ root, files }: CodeFiles): {
  readonly sources: readonly StyleSource[];
  readonly known: KnownVariables;
} {
  const sources = files
    .filter((path) => matches(path, styleFiles) && !matches(path, testFiles) && !isOthersCode(path))
    .map((path) => ({ path, part: packageFolderOf(path), text: readText(root, path) }));
  return {
    sources,
    known: {
      shared: sources.filter(({ part }) => part === designSystem),
      colors: files.includes(colorFile) ? Object.keys(readJson(root, colorFile)) : [],
      builtAtRunTime: ["go-line", "on-count", "on-ink"],
    },
  };
}

export function checkStyleVariables(repository: CodeFiles, report: Report): void {
  const { sources, known } = readStyles(repository);
  for (const found of undeclaredVariables(sources, known)) {
    const [where = "", name = ""] = found.split(": ");
    report.refuse(
      where,
      `uses ${name}, which neither its package nor ${designSystem} declares, so the browser silently drops the style`,
      `Correct the name, or declare it in this package or in ${designSystem}. Where it may be missing, give var() a fallback`,
    );
  }
}
