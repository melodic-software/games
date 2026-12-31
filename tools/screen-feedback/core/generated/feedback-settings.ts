// @generated from tools/screen-feedback/schemas/feedback-settings.schema.json by npm run generate

/**
 * Everything in the tool grows with it.
 */
type TextSize = number;
/**
 * Page: like the page. Opposite: the other one, so the tool stands out.
 */
type Theme = Page | Light | Dark | Opposite;
type Page = "page";
type Light = "light";
type Dark = "dark";
type Opposite = "opposite";
/**
 * What Enter does with a comment. Ctrl+Enter always sends it.
 */
type Enter = Adds | Sends;
type Adds = "add";
type Sends = "send";
/**
 * Starts and ends pointing. For a page that needs these keys itself.
 */
type Shortcut = AltShiftF | AltShiftC | AltShiftP | AltShiftK;
type AltShiftF = "Alt+Shift+F";
type AltShiftC = "Alt+Shift+C";
type AltShiftP = "Alt+Shift+P";
type AltShiftK = "Alt+Shift+K";
/**
 * Automatic: with each comment. On request: only the ones you take.
 */
type Screenshots = Automatic | OnRequest;
type Automatic = "auto";
type OnRequest = "on-request";
/**
 * Open: of what is not finished. A new comment shows hidden ones again.
 */
type Marks = Open | All | None;
type Open = "open";
type All = "all";
type None = "none";
/**
 * Loading empties forms. Never while you write here.
 */
type NewVersion = Asks | Loads;
type Asks = "ask";
type Loads = "auto";
/**
 * Animations and videos of the page stand still while you mark.
 */
type PauseMotion = On | Off;
type On = true;
type Off = false;
/**
 * What you clicked and opened. Never what you typed.
 */
type LastActions = On1 | Off1;
type On1 = true;
type Off1 = false;
/**
 * Errors that the page reported.
 */
type PageErrors = On2 | Off2;
type On2 = true;
type Off2 = false;
/**
 * URL, method and status, also of errors such as 404. Never the content.
 */
type FailedRequests = On3 | Off3;
type On3 = true;
type Off3 = false;
/**
 * Its name, language, colors and zoom.
 */
type Browser = On4 | Off4;
type On4 = true;
type Off4 = false;
/**
 * Of the main button. Opposite: across on the color wheel, marks too.
 */
type MainColor = Page1 | Opposite1 | Own;
type Page1 = "page";
type Opposite1 = "opposite";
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
type Font = Own2 | Page3;
type Own2 = "own";
type Page3 = "page";

/**
 * What may be set, with its default. The types, the checks, both files, the command with its help, and the menu are made from this one.
 */
export interface FeedbackSettings {
  /**
   * Where an editor finds these rules. It sets nothing.
   */
  $schema?: string;
  textSize?: TextSize;
  theme?: Theme;
  enter?: Enter;
  shortcut?: Shortcut;
  screenshots?: Screenshots;
  marks?: Marks;
  reload?: NewVersion;
  pause?: PauseMotion;
  actions?: LastActions;
  pageErrors?: PageErrors;
  failedRequests?: FailedRequests;
  browser?: Browser;
  mainColor?: MainColor;
  pageColor?: PageColor;
  border?: Border;
  shadow?: Shadow;
  corners?: Corners;
  font?: Font;
}
