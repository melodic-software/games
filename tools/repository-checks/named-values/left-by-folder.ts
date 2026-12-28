import { packageDepth } from "../repository.ts";

export interface Place {
  readonly path: string;
  readonly line: number;
  readonly name: string;
}

export const describePlace = ({ path, line, name }: Place): string => `${path}:${line}: ${name}`;

const namesIn = (path: string): string[] => path.split("/").filter((name) => name !== "");

/** What is left in each package, or in each part of one folder, the fullest first. */
export function leftByFolder(places: readonly Place[], folder = ""): string[] {
  const names = namesIn(folder);
  const depth = names.length === 0 ? packageDepth : names.length + 1;
  const within = names.join("/");
  if (places.some(({ path }) => path === within)) {
    return places.filter(({ path }) => path === within).map(describePlace);
  }
  const inside = places.filter(({ path }) => names.every((name, at) => namesIn(path)[at] === name));
  const parts = Map.groupBy(inside, ({ path }) => namesIn(path).slice(0, depth).join("/"));
  return [...parts]
    .toSorted(([one, some], [other, more]) => more.length - some.length || one.localeCompare(other))
    .map(([part, { length }]) => `${length} ${part}`);
}
