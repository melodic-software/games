import { rememberWords } from "./known-strings.ts";
import { type Piece, piecesOf } from "./message-format.ts";
import { asTestLanguage, testLanguage } from "./pseudolocale.ts";

/** Every text of one folder in one language, by an id that never changes. */
export type Table<Id extends string = string> = Readonly<Record<Id, string>>;
type Filling = Readonly<Record<string, string | number>>;
export type Words<Id extends string = string> = (id: Id, filling?: Filling) => string;

interface Choices {
  readonly language?: string;
  readonly folder?: string;
}

/** The language of this page: ?language=de in its address, and English without that. */
export const languageNow = (): string =>
  new URLSearchParams(globalThis.location?.search).get("language") ?? "en";

function languagesFor(language: string): string[] {
  const [broad = "en"] = language.split("-");
  return [...new Set([language, broad, "en"])];
}

/**
 * The words of one folder, from its files. English has them all, so a wrong id does not compile. A
 * text that no language has is shown as its id between marks, so that somebody sees it. A text that
 * cannot be read is shown as it stands, also between marks, and the browser or Node reports its
 * file. The rest goes on.
 */
export function wordsFrom<Id extends string>(
  files: { readonly en: Table<Id> } & Readonly<Record<string, Partial<Table<Id>>>>,
  { language = languageNow(), folder = "words" }: Choices = {},
): Words<Id> {
  const languages = languagesFor(language);
  const known = new Map<Id, readonly Piece[]>();
  const isTest = language === testLanguage;

  function piecesFor(id: Id): readonly Piece[] {
    const from = languages.find((one) => files[one]?.[id] !== undefined);
    const text = from && files[from]?.[id];
    if (text === undefined) {
      return [`‹${id}›`];
    }
    try {
      const pieces = piecesOf(text);
      return isTest ? asTestLanguage(pieces) : pieces;
    } catch (error) {
      report(new Error(`${folder}/${from}.json, "${id}": ${(error as Error).message}`));
      return [`‹${text}›`];
    }
  }
  function piecesOnce(id: Id): readonly Piece[] {
    const pieces = known.get(id) ?? piecesFor(id);
    known.set(id, pieces);
    return pieces;
  }
  rememberWords({
    folder,
    ids: Object.keys(files.en),
    piecesOf: (id) => piecesOnce(id as Id),
  });
  return (id, filling = {}) =>
    piecesOnce(id)
      .map((piece) =>
        typeof piece === "string" ? piece : String(filling[piece.name] ?? `{$${piece.name}}`),
      )
      .join("");
}

function report(trouble: Error): void {
  if (globalThis.reportError) {
    globalThis.reportError(trouble);
  } else {
    globalThis.process?.emitWarning(trouble);
  }
}
