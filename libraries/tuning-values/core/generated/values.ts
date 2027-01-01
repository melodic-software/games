// @generated from libraries/tuning-values/schemas/values.schema.json by npm run generate

type Value = {
  kind: "number" | "switch" | "choice" | "color";
  label: string;
  group: string;
  /**
   * What a person sees it do, in one sentence.
   */
  help?: string;
  /**
   * What is seen when it goes down, in a few words. It stands at the low end.
   */
  less?: string;
  /**
   * The same for going up, at the high end.
   */
  more?: string;
  /**
   * Completes the sentence: It counts … For a value that does nothing most of the time.
   */
  when?: string;
  /**
   * How its effect can be shown. A look and a sound never change the rules.
   */
  changes?: "movement" | "look" | "sound" | "limit" | "chance";
  /**
   * Name of the fact of a thing in which its effect shows best, as in scene-objects.
   */
  tells?: string;
  start: Setting;
  now: Setting;
  /**
   * For a color: the one that counts while the setting is "auto". Left out, it cannot be "auto".
   */
  auto?: string;
  min?: number;
  max?: number;
  /**
   * Counted from min.
   */
  step?: number;
  /**
   * Empty when it has none.
   */
  unit?: string;
  /**
   * The unit as short as it fits in a row, such as ° for degrees. It is the same in every language.
   */
  sign?: string;
  /**
   * @minItems 1
   */
  options?: [string, ...string[]];
  /**
   * What a person reads for each option, in the same order. Left out, the option itself.
   *
   * @minItems 1
   */
  optionWords?: [string, ...string[]];
  /**
   * True when a change waits for the next run.
   */
  restart?: boolean;
};
type Setting = number | boolean | string;

/**
 * Everything a person may change while something runs, with its value now.
 */
export interface Values {
  format: "values";
  version: 1;
  /**
   * What they belong to: a game, a character, a sound.
   */
  subject: string;
  /**
   * What a person reads for the subject. Left out, the subject itself.
   */
  name?: string;
  /**
   * Each value by its id, in the order to show them.
   */
  values: { [k: string]: Value };
}
