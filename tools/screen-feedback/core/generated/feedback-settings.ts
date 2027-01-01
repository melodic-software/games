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
type PauseMotion = On | Off;
type On = true;
type Off = false;
/**
 * On: a tool stays active after a mark, until you turn it off.
 */
type ToolLock = On1 | Off1;
type On1 = true;
type Off1 = false;
/**
 * Steps aside: only title and tools stay until the mark is made.
 */
type WhileMarking = StepsAside | Stays;
type StepsAside = "aside";
type Stays = "stays";
/**
 * What you clicked and opened. Never what you typed.
 */
type LastActions = On2 | Off2;
type On2 = true;
type Off2 = false;
/**
 * Errors that the page reported.
 */
type PageErrors = On3 | Off3;
type On3 = true;
type Off3 = false;
/**
 * URL, method and status, also of errors such as 404. Never the content.
 */
type FailedRequests = On4 | Off4;
type On4 = true;
type Off4 = false;
/**
 * Its name, language, colors and zoom.
 */
type Browser = On5 | Off5;
type On5 = true;
type Off5 = false;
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
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Point = Shown1 | Off6 | Hidden1;
type Shown1 = "shown";
type Off6 = "off";
type Hidden1 = "hidden";
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Rectangle = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Ellipse = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Arrow = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Pen = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type WholePage = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Marks1 = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Screenshot = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type SendAll = Shown1 | Off6 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Place = Shown1 | Off6 | Hidden1;
/**
 * Hidden: it is away.
 */
type Search = Shown2 | Hidden2;
type Shown2 = "shown";
type Hidden2 = "hidden";
/**
 * Hidden: it is away.
 */
type ListOfComments = Shown2 | Hidden2;
/**
 * Hidden: it is away.
 */
type Files = Shown2 | Hidden2;
/**
 * Hidden: it is away.
 */
type Details = Shown2 | Hidden2;
/**
 * Hidden: it is away.
 */
type Callouts = Shown2 | Hidden2;
/**
 * Docked in a corner or at a side, beside the mark, in the panel, or loose.
 */
type Place1 =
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
  controls?: Controls;
  windows?: Windows;
}
/**
 * Which tools and parts are there. The state of the agent, the settings, writing and sending are always there.
 */
interface Controls {
  point?: Point;
  rectangle?: Rectangle;
  ellipse?: Ellipse;
  arrow?: Arrow;
  pen?: Pen;
  wholePage?: WholePage;
  marks?: Marks1;
  screenshot?: Screenshot;
  sendAll?: SendAll;
  place?: Place;
  search?: Search;
  comments?: ListOfComments;
  files?: Files;
  details?: Details;
  callouts?: Callouts;
}
/**
 * Where each window of the tool stands. Sizes are in text sizes, so a window grows with its text.
 */
interface Windows {
  [k: string]: WindowPlacement;
}
export interface WindowPlacement {
  place?: Place1;
  lastPlace?: LastPlace;
  x?: Left;
  y?: Top;
  width?: Width;
  height?: Height;
  sideWidth?: WidthAtASide;
  bottomHeight?: HeightAtTheBottom;
  sheetHeight?: HeightOfTheSheet;
  share?: ShareOfTheSide;
  isFolded?: Folded;
}
