// @generated from tools/screen-feedback/schemas/feedback-theme.schema.json by npm run generate

type Name = string;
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
type Panel = "auto" | Color;
type Color = string;
/**
 * The words on the panel.
 */
type Text = "auto" | Color;
/**
 * The key for the next step.
 */
type MainKey = "auto" | Color;
/**
 * Words on the panel that matter less.
 */
type SoftText = "auto" | Color;
/**
 * The ground of what the agent answers.
 */
type Answers = "auto" | Color;
/**
 * The ground that levers slide in.
 */
type Slots = "auto" | Color;
/**
 * The line around the panel and its keys.
 */
type Border = "auto" | Color;
/**
 * The ground of the fields that you write in.
 */
type Fields = "auto" | Color;
/**
 * The words that you write, and those on keys.
 */
type TextInFieldsAndOnKeys = "auto" | Color;
/**
 * The line around the fields that you write in.
 */
type BorderOfFields = "auto" | Color;
/**
 * The top of a key.
 */
type Keys = "auto" | Color;
/**
 * The side of a key, which makes it look raised.
 */
type SideOfKeys = "auto" | Color;
/**
 * The words on the main key.
 */
type TextOnTheMainKey = "auto" | Color;
/**
 * The ground of the number of a comment.
 */
type Badge = "auto" | Color;
/**
 * The number on a badge.
 */
type TextOnABadge = "auto" | Color;
/**
 * The sign that something is done.
 */
type Good = "auto" | Color;
/**
 * The sign that something needs care.
 */
type Warning = "auto" | Color;
/**
 * The ring around what the keyboard is on.
 */
type Focus = "auto" | Color;
/**
 * The lines and numbers that you put on the page.
 */
type Marks = "auto" | Color;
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
 * A look of the tool with a name. The values are settings: what somebody sets lies on top of them. The rules of the values stand here once, for themes and for settings.
 */
export interface FeedbackTheme {
  /**
   * Where an editor finds these rules. It sets nothing.
   */
  $schema?: string;
  format: "feedback-theme";
  /**
   * A file of another version is refused.
   */
  version: 1;
  name: Name;
  values: Look;
}
/**
 * What differs from the defaults.
 */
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
