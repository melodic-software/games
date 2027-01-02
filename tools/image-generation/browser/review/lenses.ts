import {
  type Lens,
  plainLens,
  repeatLens,
  silhouetteLens,
  squintLens,
} from "@melodic-software/image-comparison";

/** The ways to look at one kind of picture, the first one first. Is given what the page would offer by itself. */
export type LensesFor = (
  kind: string,
  usual: readonly Lens[],
) => readonly Lens[] | Promise<readonly Lens[]>;

const byKind: readonly (readonly [kind: RegExp, lenses: readonly Lens[]])[] = [
  [/pattern/, [repeatLens, plainLens, squintLens]],
  [/material|texture/, [plainLens, repeatLens, squintLens]],
  [/character/, [plainLens, squintLens, silhouetteLens]],
];
const forAnything = [plainLens, squintLens];

const usualFor = (kind: string): readonly Lens[] =>
  byKind.find(([words]) => words.test(kind))?.[1] ?? forAnything;

/** Asks the module at that address as well, when there is one. */
export async function openLenses(address: string | undefined) {
  const own: { readonly lensesFor: LensesFor } | undefined = address && (await import(address));
  return async (kind: string): Promise<readonly Lens[]> => {
    const usual = usualFor(kind);
    return own ? await own.lensesFor(kind, usual) : usual;
  };
}
