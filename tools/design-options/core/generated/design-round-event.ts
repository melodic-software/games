// @generated from tools/design-options/schemas/design-round-event.schema.json by npm run generate

/**
 * What a look-round puts into the data of news/1. The names are look.answered, look.finished, and look.closed when the page is no longer served.
 */
export interface LookNews {
  /**
   * Id of the round.
   */
  round: string;
  /**
   * Id of the question.
   */
  question?: string;
  /**
   * Id of the option.
   */
  option?: string;
  verdict?: "yes" | "almost" | "no" | null;
  /**
   * Options with a verdict, in the whole round.
   */
  answered: number;
  /**
   * Options that ask for one.
   */
  of: number;
  isFinished: boolean;
  /**
   * The look-answer, which has everything that was said.
   */
  file: string;
}
