import type { Piece } from "./message-format.ts";

interface Source {
  readonly folder: string;
  readonly ids: readonly string[];
  readonly piecesOf: (id: string) => readonly Piece[];
}
interface Known {
  readonly id: string;
  readonly folder: string;
}
interface WithGaps extends Known {
  readonly pattern: RegExp;
  readonly isOurs: readonly boolean[];
}
interface AllKnown {
  readonly sources: number;
  readonly whole: ReadonlyMap<string, readonly Known[]>;
  readonly withGaps: readonly WithGaps[];
}

const fewestLettersToTell = 4;
const longestText = 200;
const longestNumber = 12;
const veil = "▒";

const sources: Source[] = [];
let known: AllKnown = { sources: 0, whole: new Map(), withGaps: [] };

export const rememberWords = (source: Source): void => {
  sources.push(source);
};

const isText = (piece: Piece): piece is string => typeof piece === "string";
const withoutEnds = (pieces: readonly Piece[]): readonly Piece[] =>
  pieces.map((piece, at) => {
    const begun = isText(piece) && at === 0 ? piece.trimStart() : piece;
    return isText(begun) && at === pieces.length - 1 ? begun.trimEnd() : begun;
  });

function readAll(): AllKnown {
  const whole = new Map<string, readonly Known[]>();
  const withGaps: WithGaps[] = [];
  for (const { folder, ids, piecesOf } of sources) {
    for (const id of ids) {
      const pieces = withoutEnds(piecesOf(id));
      const ours = pieces.filter(isText).join("");
      if (pieces.every(isText)) {
        whole.set(ours, [...(whole.get(ours) ?? []), { id, folder }]);
      } else if (ours.replaceAll(/\P{L}/gu, "").length >= fewestLettersToTell) {
        const parts = pieces.map((piece) => (isText(piece) ? `(${RegExp.escape(piece)})` : "(.+)"));
        const pattern = new RegExp(`^${parts.join("")}$`, "s");
        withGaps.push({ id, folder, pattern, isOurs: pieces.map(isText) });
      }
    }
  }
  return { sources: sources.length, whole, withGaps };
}
function knownNow(): AllKnown {
  if (known.sources !== sources.length) {
    known = readAll();
  }
  return known;
}

/**
 * The id of words that stand on the screen, or nothing when no file has them. When several files
 * have them, the one counts whose folder has one of the names in `near`.
 */
export function wordIdOf(shown: string, near: readonly string[] = []): string | undefined {
  const text = shown.trim();
  if (text === "" || text.length > longestText) {
    return undefined;
  }
  const { whole, withGaps } = knownNow();
  const found = whole.get(text) ?? withGaps.filter(({ pattern }) => pattern.test(text));
  const isNear = ({ folder }: Known): boolean =>
    folder.split("/").some((part) => near.includes(part));
  return (found.find(isNear) ?? found[0])?.id;
}

const veiled = (text: string): string => text.replaceAll(/\S/g, veil);
const isSmallNumber = (text: string): boolean =>
  text.length <= longestNumber && !/\p{L}|\d{4}/u.test(text);

/**
 * What a screen shows, for a report that leaves this device. Only words of our own files and small
 * numbers stay. All else, such as a name, a code or what somebody wrote, becomes blocks.
 */
export function withoutForeignWords(shown: string): string {
  const text = shown.trim();
  if (text === "" || isSmallNumber(text)) {
    return text;
  }
  if (text.length > longestText) {
    return veiled(text);
  }
  const { whole, withGaps } = knownNow();
  if (whole.has(text)) {
    return text;
  }
  for (const { pattern, isOurs } of withGaps) {
    const [, ...pieces] = pattern.exec(text) ?? [];
    if (pieces.length > 0) {
      return pieces
        .map((piece, at) =>
          isOurs[at] || isSmallNumber(piece) || whole.has(piece) ? piece : veiled(piece),
        )
        .join("");
    }
  }
  return veiled(text);
}
