// @generated from tools/design-options/schemas/design-round-event.schema.json by npm run generate

/**
 * What a design round puts into the data of tool-event/1. The names are design-round.answered, design-round.finished, and design-round.closed when the page is no longer served.
 */
export interface DesignRoundEvent {
  /**
   * Id of the round.
   */
  round: string;
  /**
   * Id of the question.
   */
  question?: string;
  /**
   * Id of the option. The round may no longer have it: then the text says so.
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
   * The design-answer, which has everything that was said.
   */
  file: string;
}
