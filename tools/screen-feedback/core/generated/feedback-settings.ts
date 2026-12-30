// @generated from tools/screen-feedback/schemas/feedback-settings.schema.json by npm run generate

/**
 * Everything in the tool grows with it.
 */
type TextSize = number;
/**
 * Page: like the page. Reversed: the other one, so the tool stands out.
 */
type LightOrDark = Page | Light | Dark | Reversed;
type Page = "page";
type Light = "light";
type Dark = "dark";
type Reversed = "reversed";
/**
 * What Enter does with a comment. Ctrl+Enter always sends it.
 */
type Enter = KeepsIt | SendsIt;
type KeepsIt = "together";
type SendsIt = "at-once";
/**
 * Starts and ends pointing. For a page that needs these keys itself.
 */
type Shortcut = AltShiftF | AltShiftC | AltShiftP | AltShiftK;
type AltShiftF = "Alt+Shift+F";
type AltShiftC = "Alt+Shift+C";
type AltShiftP = "Alt+Shift+P";
type AltShiftK = "Alt+Shift+K";
/**
 * Of the main button. Opposite: across on the color wheel, marks too.
 */
type MainColor = Page1 | Opposite | Own;
type Page1 = "page";
type Opposite = "opposite";
type Own = "own";
/**
 * How much color of the page comes into the panel. 0 is gray.
 */
type PageColor = number;
/**
 * Of the panel. 0 is none.
 */
type Border = number;
/**
 * Of the panel. 0 is none.
 */
type Shadow = number;
/**
 * Page: as round as the buttons of the page.
 */
type Corners = Own1 | Page2;
type Own1 = "own";
type Page2 = "page";
/**
 * Page: the font of the page.
 */
type Letters = Own2 | Page3;
type Own2 = "own";
type Page3 = "page";

/**
 * What may be set, with its default. The types, the checks, both files, the command with its help, and the menu are made from this one. In the tag of a script a name is written as HTML writes it: textSize is data-text-size.
 */
export interface FeedbackSettings {
  textSize?: TextSize;
  colorScheme?: LightOrDark;
  send?: Enter;
  shortcut?: Shortcut;
  mainColor?: MainColor;
  pageColor?: PageColor;
  border?: Border;
  shadow?: Shadow;
  corners?: Corners;
  font?: Letters;
}
