import { existsSync, readFileSync } from "node:fs";

export function keptSettings(personFile: string): Readonly<Record<string, unknown>> {
  if (!existsSync(personFile)) {
    return {};
  }
  const { windows: _whereTheyStand, ...others } = JSON.parse(readFileSync(personFile, "utf8"));
  return others;
}
