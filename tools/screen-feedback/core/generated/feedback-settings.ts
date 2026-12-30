// @generated from tools/screen-feedback/schemas/feedback-settings.schema.json by npm run generate

/**
 * Whose colors, font and corners the tool has. Colors are corrected until they can be read.
 */
type Style = Page | Own;
type Page = "page";
type Own = "own";
/**
 * Page: after the background that is really seen.
 */
type LightOrDark = Page1 | Light | Dark;
type Page1 = "page";
type Light = "light";
type Dark = "dark";
/**
 * Everything in the tool grows with it.
 */
type TextSize = number;
/**
 * What Enter does with a comment. Ctrl+Enter always sends it.
 */
type Enter = KeepsIt | SendsIt;
type KeepsIt = "together";
type SendsIt = "at-once";
/**
 * Starts and ends pointing. For a page that needs the usual keys itself.
 */
type Shortcut = AltShiftF | AltShiftC | AltShiftP | AltShiftK;
type AltShiftF = "Alt+Shift+F";
type AltShiftC = "Alt+Shift+C";
type AltShiftP = "Alt+Shift+P";
type AltShiftK = "Alt+Shift+K";

/**
 * What may be set, with its default. The types, the checks, both files, the command with its help, and the menu are made from this one.
 */
export interface FeedbackSettings {
  /**
   * Where an editor finds these rules. It sets nothing.
   */
  $schema?: string;
  theme?: Style;
  colorScheme?: LightOrDark;
  textSize?: TextSize;
  send?: Enter;
  shortcut?: Shortcut;
}
