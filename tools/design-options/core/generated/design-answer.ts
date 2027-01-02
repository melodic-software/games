// @generated from tools/design-options/schemas/design-answer.schema.json by npm run generate

/**
 * What a person said in one design round. The page writes it after every change, and the next round is made from it.
 */
export interface DesignAnswer {
  format: "design-answer";
  version: 1;
  /**
   * Id of the design round.
   */
  round: string;
  title: string;
  /**
   * A role, such as owner or player. Never a name.
   */
  by: string;
  /**
   * Milliseconds since 1970.
   */
  changedAt: number;
  /**
   * The person said that this is all. Every later change turns it back, except in a blind round, where only words can change after it.
   */
  isFinished: boolean;
  /**
   * Empty in a blind round, which has comparisons.
   */
  questions: Question[];
  /**
   * Only in a blind round: names the order that was drawn. What a page with another edition sent is only in the history.
   */
  edition?: string;
  /**
   * Only in a blind round: a SHA-256 digest of all that the person sees of the questions and their options, with the content of their files. If it changes after something was answered and before the end, the round needs another id.
   */
  fingerprint?: string;
  /**
   * What was said in a blind round, one for each question. It is here from the first opening, because it holds the order that was drawn. Until isFinished, do not tell the person which letter is which option.
   */
  comparisons?: Comparison[];
  /**
   * About the whole round.
   */
  words: string;
  /**
   * Anything for the people and agents who build it. Never shown.
   */
  notes?: { [k: string]: unknown };
}
export interface Question {
  id: string;
  question: string;
  options: Option[];
}
export interface Option {
  id: string;
  name: string;
  /**
   * yes: it goes on as it is. almost: it goes on and is repaired. no: it is left out, except for what is kept from it.
   */
  verdict: "yes" | "almost" | "no" | null;
  words: string;
  /**
   * What the next round takes over from this option, whatever the verdict is.
   */
  keep: string;
  /**
   * Tried in the running game, and not only seen.
   */
  wasPlayed: boolean;
  spots: Spot[];
}
export interface Spot {
  id: number;
  /**
   * The picture, film or sound.
   */
  file: string;
  /**
   * What the page called it.
   */
  shows: string;
  /**
   * Right and down, in percent of the whole file.
   *
   * @minItems 2
   * @maxItems 2
   */
  point: [number, number];
  /**
   * When, in a film or a sound.
   */
  seconds?: number;
  /**
   * keep: the next round takes it over, whatever the verdict is. change: it is wrong here.
   */
  means: "keep" | "change" | null;
  words: string;
}
export interface Comparison {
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
export interface ComparedOption {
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
