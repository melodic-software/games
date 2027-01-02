// @generated from tools/design-options/schemas/design-round-event.schema.json by npm run generate

/**
 * What a design round puts into the data of tool-event/1. The names are design-round.answered, design-round.finished, design-round.blocked when a blind round cannot go on because of a change, and design-round.closed when the page is no longer served.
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
   * Options with a verdict, in the whole round. In a blind round: questions with an answer.
   */
  answered: number;
  /**
   * Options that ask for one. In a blind round: all questions.
   */
  of: number;
  isFinished: boolean;
  /**
   * Only in a blind round that is finished: each choice, and which letter each option had. Before that, an event has only the count, because the person can see the terminal.
   */
  comparisons?: Comparison[];
  /**
   * The design-answer, which has everything that was said.
   */
  file: string;
}
interface Comparison {
  id: string;
  question: string;
  /**
   * In the order that was drawn, as the person saw them.
   */
  options: ComparedOption[];
  /**
   * null: no answer yet.
   */
  preference: null | PrefersOne | SeesNoDifference;
  words: string;
}
interface ComparedOption {
  /**
   * What the page called it.
   */
  letter: string;
  id: string;
  name: string;
}
interface PrefersOne {
  says: "prefers";
  /**
   * Id of the option.
   */
  option: string;
}
interface SeesNoDifference {
  says: "no-difference";
}
