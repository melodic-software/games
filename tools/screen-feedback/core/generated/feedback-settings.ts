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
 * They act only while you are in the tool, never while you are in the page.
 */
type ShortcutLetters = On | Off;
type On = true;
type Off = false;
/**
 * Automatic: with each comment. On request: only the ones you take.
 */
type Screenshots = Automatic | OnRequest;
type Automatic = "auto";
type OnRequest = "on-request";
/**
 * Marks of the listed comments. A new comment shows hidden ones again.
 */
type Marks = Shown | Hidden;
type Shown = true;
type Hidden = false;
/**
 * Loading empties forms. Never while you write here.
 */
type NewVersion = Asks | Loads;
type Asks = "ask";
type Loads = "auto";
/**
 * Animations and videos of the page stand still while you mark.
 */
type PauseMotion = On1 | Off1;
type On1 = true;
type Off1 = false;
/**
 * On: a tool stays active after a mark, until you turn it off.
 */
type ToolLock = On2 | Off2;
type On2 = true;
type Off2 = false;
/**
 * Steps aside: only title and tools stay until the mark is made.
 */
type WhileMarking = StepsAside | Stays;
type StepsAside = "aside";
type Stays = "stays";
/**
 * What you clicked and opened. Never what you typed.
 */
type LastActions = On3 | Off3;
type On3 = true;
type Off3 = false;
/**
 * Errors that the page reported.
 */
type PageErrors = On4 | Off4;
type On4 = true;
type Off4 = false;
/**
 * URL, method and status, also of errors such as 404. Never the content.
 */
type FailedRequests = On5 | Off5;
type On5 = true;
type Off5 = false;
/**
 * Its name, language, colors and zoom.
 */
type Browser = On6 | Off6;
type On6 = true;
type Off6 = false;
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
 * Docked in a corner or at a side, beside the mark, in the panel, or loose.
 */
type Place =
  | BottomRight
  | BottomLeft
  | TopRight
  | TopLeft
  | LeftSide
  | RightSide
  | BottomSide
  | InThePanel
  | AtTheMark
  | Loose;
type BottomRight = "bottom-right";
type BottomLeft = "bottom-left";
type TopRight = "top-right";
type TopLeft = "top-left";
type LeftSide = "left";
type RightSide = "right";
type BottomSide = "bottom";
type InThePanel = "panel";
type AtTheMark = "mark";
type Loose = "loose";
/**
 * Where a loose window docks again.
 */
type LastPlace =
  | BottomRight1
  | BottomLeft1
  | TopRight1
  | TopLeft1
  | LeftSide1
  | RightSide1
  | BottomSide1
  | InThePanel1
  | AtTheMark1;
type BottomRight1 = "bottom-right";
type BottomLeft1 = "bottom-left";
type TopRight1 = "top-right";
type TopLeft1 = "top-left";
type LeftSide1 = "left";
type RightSide1 = "right";
type BottomSide1 = "bottom";
type InThePanel1 = "panel";
type AtTheMark1 = "mark";
/**
 * Of a loose window.
 */
type Left = number;
/**
 * Of a loose window.
 */
type Top = number;
/**
 * In a corner or loose.
 */
type Width = number;
/**
 * In a corner or loose. 0 is as high as its content.
 */
type Height = number;
/**
 * At the left or the right side.
 */
type WidthAtASide = number;
/**
 * At the bottom side.
 */
type HeightAtTheBottom = number;
/**
 * In a narrow window of the browser.
 */
type HeightOfTheSheet = number;
/**
 * Of the panel at a whole side, the first one first. What is not named comes last.
 */
type OrderOfTheZones = string[];
/**
 * Of the room that the zones of the panel have together at a whole side.
 */
type ShareOfTheSide = number;
/**
 * Only its title shows.
 */
type Folded = Yes | No;
type Yes = true;
type No = false;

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
  letters?: ShortcutLetters;
  screenshots?: Screenshots;
  marks?: Marks;
  reload?: NewVersion;
  pause?: PauseMotion;
  toolLock?: ToolLock;
  whileMarking?: WhileMarking;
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
  windows?: Windows;
}
/**
 * Where each window of the tool stands. Sizes are in text sizes, so a window grows with its text.
 */
interface Windows {
  [k: string]: WindowPlacement;
}
export interface WindowPlacement {
  place?: Place;
  lastPlace?: LastPlace;
  x?: Left;
  y?: Top;
  width?: Width;
  height?: Height;
  sideWidth?: WidthAtASide;
  bottomHeight?: HeightAtTheBottom;
  sheetHeight?: HeightOfTheSheet;
  zones?: OrderOfTheZones;
  share?: ShareOfTheSide;
  isFolded?: Folded;
}
