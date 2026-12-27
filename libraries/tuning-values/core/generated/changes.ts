// @generated from libraries/tuning-values/schemas/changes.schema.json by npm run generate

/**
 * A role, such as owner, friend or agent. Never a name. Empty if nobody said it.
 */
type Role = string;
type Setting = number | boolean | string;

/**
 * Which values were changed, from what to what. One file for each time they were kept or sent. A file is never edited: taking a change back is a new file.
 */
export interface Changes {
  format: "changes";
  version: 1;
  /**
   * What the values belong to, as in values.
   */
  subject: string;
  /**
   * When it was written, as in 2026-12-23T14:32:00Z.
   */
  at: string;
  by: Role;
  /**
   * Kept starts the game with them from now on. Sent only suggests them.
   */
  why: "kept" | "sent";
  /**
   * One line for each changed value, in the order they were last touched.
   */
  changes: {
    /**
     * Id of the value.
     */
    value: string;
    from: Setting;
    to: Setting;
    by: Role;
    at: string;
  }[];
}
