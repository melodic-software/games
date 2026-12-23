// @generated from capabilities/values/contract/values.schema.json by npm run generate

export type Value = {
  kind: "number" | "switch" | "choice" | "color";
  label: string;
  group: string;
  help?: string;
  start: Setting;
  now: Setting;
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
   * @minItems 1
   */
  options?: [string, ...string[]];
  /**
   * True when a change waits for the next run.
   */
  restart?: boolean;
};
export type Setting = number | boolean | string;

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
   * Each value by its id, in the order to show them.
   */
  values: {
    [k: string]: Value;
  };
}
