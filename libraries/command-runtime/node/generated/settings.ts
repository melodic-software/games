// @generated from libraries/command-runtime/schemas/settings.schema.json by npm run generate

/**
 * Choices that replace built-in defaults. A repository, a game and a person may each have one, in settings.json.
 */
export interface Settings {
  format: "settings";
  version: 1;
  /**
   * Each value, by the name of its setting.
   */
  settings: {
    [k: string]: unknown;
  };
}
