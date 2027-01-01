import * as plain from "@melodic-software/design-system";

type Face = Parameters<typeof plain.quietKey>[0];
type Explained = Face &
  ({ readonly name: string } | { readonly help: string }) & {
    readonly letter?: string | undefined;
  };
type Looks = Parameters<typeof plain.cap> extends [unknown, unknown, ...infer Rest] ? Rest : never;

function explained(key: HTMLButtonElement, face: Explained): HTMLButtonElement {
  if ("help" in face) {
    key.title = face.help;
  }
  if (face.letter !== undefined) {
    key.dataset.letter = face.letter;
  }
  return key;
}
export const arrows: Partial<Readonly<Record<string, readonly [number, number]>>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
export const quietKey = (face: Explained, press: () => void): HTMLButtonElement =>
  explained(plain.quietKey(face, press), face);
export const cap = (face: Explained, press: () => void, ...looks: Looks): HTMLButtonElement =>
  explained(plain.cap(face, press, ...looks), face);
