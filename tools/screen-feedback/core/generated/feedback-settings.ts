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
  screenshots?: Screenshots;
  marks?: Marks1;
  reload?: NewVersion;
  pause?: PauseMotion;
  actions?: LastActions;
  pageErrors?: PageErrors;
  failedRequests?: FailedRequests;
  browser?: Browser;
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
 * Automatic: with each comment. On request: only the ones you take.
 */
type Screenshots = Automatic | OnRequest;
type Automatic = "auto";
type OnRequest = "on-request";
/**
 * Open: of what is not finished. A new comment shows hidden ones again.
 */
type Marks1 = Open | All | None;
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
