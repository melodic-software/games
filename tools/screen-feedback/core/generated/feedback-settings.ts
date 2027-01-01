// @generated from tools/screen-feedback/schemas/feedback-settings.schema.json by npm run generate

/**
 * What may be set, with its default. The types, the checks, both files, the command with its help, and the menu are made from this one.
 */
export type FeedbackSettings = Look & {
  /**
   * Where an editor finds these rules. It sets nothing.
   */
  $schema?: string;
  theme?: Theme;
  enter?: Enter;
  shortcut?: Shortcut;
  letters?: ShortcutLetters;
  screenshots?: Screenshots;
  marks?: Marks1;
  reload?: NewVersion;
  pause?: PauseMotion;
  toolLock?: ToolLock;
  whileMarking?: WhileMarking;
  actions?: LastActions;
  pageErrors?: PageErrors;
  failedRequests?: FailedRequests;
  browser?: Browser;
  controls?: Controls;
  commentKinds?: KindsOfComments;
  windows?: Windows;
  [k: string]: unknown;
};
/**
 * Own: the tool's green. Complementary: across from the page.
 */
type ColorsFrom = Neutral | ComplementaryToThePage | Own;
type Neutral = "neutral";
type ComplementaryToThePage = "complementary";
type Own = "own";
/**
 * Opposite: the tool stands out.
 */
type LightOrDark = AsThePage | Light | Dark | Opposite;
type AsThePage = "page";
type Light = "light";
type Dark = "dark";
type Opposite = "opposite";
/**
 * How much color of the page comes into the neutral panel. 0 is gray.
 */
type PageColor = number;
/**
 * In Neutral. Opposite: across the color wheel, for marks too.
 */
type MainColor = Page | Opposite1 | Own1;
type Page = "page";
type Opposite1 = "opposite";
type Own1 = "own";
/**
 * The ground of the panel.
 */
type Panel = "auto" | string;
/**
 * The words on the panel.
 */
type Text = "auto" | string;
/**
 * The key for the next step.
 */
type MainKey = "auto" | string;
/**
 * Words on the panel that matter less.
 */
type SoftText = "auto" | string;
/**
 * The ground of what the agent answers.
 */
type Answers = "auto" | string;
/**
 * The ground that levers slide in.
 */
type Slots = "auto" | string;
/**
 * The line around the panel and its keys.
 */
type Border = "auto" | string;
/**
 * The ground of the fields that you write in.
 */
type Fields = "auto" | string;
/**
 * The words that you write, and those on keys.
 */
type TextInFieldsAndOnKeys = "auto" | string;
/**
 * The line around the fields that you write in.
 */
type BorderOfFields = "auto" | string;
/**
 * The top of a key.
 */
type Keys = "auto" | string;
/**
 * The side of a key, which makes it look raised.
 */
type SideOfKeys = "auto" | string;
/**
 * The words on the main key.
 */
type TextOnTheMainKey = "auto" | string;
/**
 * The ground of the number of a comment.
 */
type Badge = "auto" | string;
/**
 * The number on a badge.
 */
type TextOnABadge = "auto" | string;
/**
 * The sign that something is done.
 */
type Good = "auto" | string;
/**
 * The sign that something needs care.
 */
type Warning = "auto" | string;
/**
 * The ring around what the keyboard is on.
 */
type Focus = "auto" | string;
/**
 * The lines and numbers that you put on the page.
 */
type Marks = "auto" | string;
/**
 * Everything in the tool grows with it.
 */
type TextSize = number;
/**
 * Page: the font of the page.
 */
type Font = Own2 | Page1 | System | Serif | Mono;
type Own2 = "own";
type Page1 = "page";
type System = "system";
type Serif = "serif";
type Mono = "mono";
/**
 * The room between things and around them.
 */
type Spacing = number;
/**
 * How tall keys and rows are.
 */
type HeightOfKeys = number;
/**
 * No key is lower than this, so that a finger hits it.
 */
type SmallestTarget = number;
/**
 * Page: as round as the buttons of the page.
 */
type CornersFrom = Own3 | Page2;
type Own3 = "own";
type Page2 = "page";
/**
 * Of keys and fields, when corners are the tool's own.
 */
type Corners = number;
/**
 * When corners are the tool's own.
 */
type CornersOfPanels = number;
/**
 * Of the panel. 0 is none.
 */
type Border1 = number;
/**
 * Of the panel. 0 is none.
 */
type Shadow = number;
/**
 * How far keys stand out. 0 is flat.
 */
type DepthOfKeys = number;
/**
 * Of the panel. Below 100 the page shines through.
 */
type Opacity = number;
/**
 * A look with a name. What you set below lies on top of it.
 */
type Theme = string;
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
type Marks1 = Shown | Hidden;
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
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Point = Shown1 | Off7 | Hidden1;
type Shown1 = "shown";
type Off7 = "off";
type Hidden1 = "hidden";
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Rectangle = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Ellipse = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Arrow = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Pen = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type WholePage = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Marks2 = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Screenshot = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type SendAll = Shown1 | Off7 | Hidden1;
/**
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Place = Shown1 | Off7 | Hidden1;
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
 * Off: it stays where it is, but cannot be used. Hidden: it is away.
 */
type Themes = Shown1 | Off7 | Hidden1;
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

interface Look {
  palette?: ColorsFrom;
  colorScheme?: LightOrDark;
  pageColor?: PageColor;
  mainColor?: MainColor;
  surface?: Panel;
  onSurface?: Text;
  primary?: MainKey;
  onSurfaceVariant?: SoftText;
  surfaceContainer?: Answers;
  sliderTrack?: Slots;
  outline?: Border;
  input?: Fields;
  onInput?: TextInFieldsAndOnKeys;
  inputBorder?: BorderOfFields;
  button?: Keys;
  buttonSide?: SideOfKeys;
  onPrimary?: TextOnTheMainKey;
  badge?: Badge;
  onBadge?: TextOnABadge;
  success?: Good;
  warning?: Warning;
  focusBorder?: Focus;
  mark?: Marks;
  textSize?: TextSize;
  font?: Font;
  spacing?: Spacing;
  keyHeight?: HeightOfKeys;
  targetSize?: SmallestTarget;
  cornersFrom?: CornersFrom;
  corners?: Corners;
  panelCorners?: CornersOfPanels;
  border?: Border1;
  shadow?: Shadow;
  keyDepth?: DepthOfKeys;
  opacity?: Opacity;
  [k: string]: unknown;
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
  marks?: Marks2;
  screenshot?: Screenshot;
  sendAll?: SendAll;
  place?: Place;
  search?: Search;
  comments?: ListOfComments;
  files?: Files;
  details?: Details;
  callouts?: Callouts;
  themes?: Themes;
}
/**
 * What a comment can be, each kind by its id with the label that the person reads. A request that names its own shows those instead.
 */
interface KindsOfComments {
  [k: string]: string;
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
  zones?: OrderOfTheZones;
  share?: ShareOfTheSide;
  isFolded?: Folded;
}
