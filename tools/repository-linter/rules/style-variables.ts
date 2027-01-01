import type { Report } from "../report.ts";
import { type HeldFiles, matches, readJson, readText, testFiles } from "../repository.ts";
import { isVendored, moduleOf } from "../settings.ts";
import { type KnownVariables, type StyleSource, undeclaredVariables } from "../style-variables.ts";

const designSystem = "libraries/design-system";
const colorFile = `${designSystem}/browser/theme/colors.json`;

export function readStyles({ root, files, selection, settings }: HeldFiles): {
  readonly sources: readonly StyleSource[];
  readonly known: KnownVariables;
} {
  const styleFiles = settings.modules.map((module) => `${module}/**/*.{css,html,ts}`);
  const isSharedSelected = selection.includesPartOf(designSystem);
  const isSelected = (module: string): boolean =>
    isSharedSelected || module === designSystem || selection.includesPartOf(module);
  const sources = files
    .filter((path) => isSelected(moduleOf(settings, path) ?? path))
    .filter(
      (path) =>
        matches(path, styleFiles) && !matches(path, testFiles) && !isVendored(settings, path),
    )
    .map((path) => ({
      path,
      module: moduleOf(settings, path) ?? path,
      text: readText(root, path),
    }));
  return {
    sources,
    known: {
      shared: sources.filter(({ module }) => module === designSystem),
      colors: files.includes(colorFile) ? Object.keys(readJson(root, colorFile)) : [],
      builtAtRunTime: ["go-line", "on-count", "on-ink"],
    },
  };
}

export function checkStyleVariables(repository: HeldFiles, report: Report): void {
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
