export interface Written {
  readonly words: string;
  readonly pictures: readonly Blob[];
}
interface Attempt extends Written {
  readonly id: string;
}
/**
 * Brings it to where it belongs. Answers with nothing once it is there, and otherwise with a
 * sentence that says why not. The same content sent again has the same id, so whoever takes it can
 * leave out what arrived already.
 */
export type Deliver = (written: Attempt) => Promise<string | undefined>;

/** Gives the same id to the same content for as long as it has not arrived. */
export function attempts() {
  let last: (Attempt & { readonly deliver: Deliver }) | undefined;
  const isAgain = (deliver: Deliver, { words, pictures }: Written): boolean =>
    last?.deliver === deliver &&
    last.words === words &&
    last.pictures.length === pictures.length &&
    last.pictures.every((picture, at) => picture === pictures[at]);

  return {
    next(deliver: Deliver, written: Written): Attempt {
      const id = last && isAgain(deliver, written) ? last.id : crypto.randomUUID();
      last = { ...written, id, deliver };
      return { ...written, id };
    },
    arrived(): void {
      last = undefined;
    },
  };
}
