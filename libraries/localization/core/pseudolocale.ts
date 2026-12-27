import type { Piece } from "./message-format.ts";

/** English with accents, brackets and more letters, as Android names it. */
export const testLanguage = "en-XA";

const accents: Readonly<Record<string, string>> = {
  a: "å",
  c: "ç",
  e: "é",
  i: "î",
  n: "ñ",
  o: "ö",
  u: "û",
  y: "ý",
  A: "Å",
  C: "Ç",
  E: "É",
  I: "Î",
  N: "Ñ",
  O: "Ö",
  U: "Û",
  Y: "Ý",
};
const growth = [
  { upTo: 10, times: 2 },
  { upTo: 20, times: 1.8 },
  { upTo: 30, times: 1.6 },
  { upTo: 50, times: 1.4 },
  { upTo: 70, times: 1.5 },
  { upTo: Number.POSITIVE_INFINITY, times: 1.3 },
];
const more = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const accented = (text: string): string =>
  text.replaceAll(/[A-Za-z]/g, (letter) => accents[letter] ?? letter);

/** What was not made longer, or has no brackets, did not come from a file of words. */
export function asTestLanguage(pieces: readonly Piece[]): readonly Piece[] {
  const letters = pieces.filter((piece) => typeof piece === "string").join("").length;
  const isSign = !pieces.some((piece) => typeof piece === "string" && /\p{L}/u.test(piece));
  if (isSign) {
    return pieces;
  }
  const { times } = growth.find(({ upTo }) => letters <= upTo) as (typeof growth)[number];
  let missing = Math.ceil(letters * (times - 1));
  let filling = "";
  for (let index = 0; missing > 0; index += 1) {
    const word = ` ${more[index % more.length]}`;
    filling += word;
    missing -= word.length;
  }
  const longer = pieces.map((piece) => (typeof piece === "string" ? accented(piece) : piece));
  return ["[", ...longer, `${accented(filling)}]`];
}
