// @generated from tools/screen-feedback/schemas/feedback-theme.schema.json by npm run generate

type Name = string;
/**
 * Built-in (own): the tool's green. Complementary: across from the page.
 */
type ColorsFrom = Neutral | ComplementaryToThePage | BuiltIn;
type Neutral = "neutral";
type ComplementaryToThePage = "complementary";
type BuiltIn = "own";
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
 * Only when "Colors from" is Neutral. Complementary: across the color wheel, for marks too.
 */
type AccentColor = Page | Complementary | BuiltIn1;
type Page = "page";
type Complementary = "complementary";
type BuiltIn1 = "own";
/**
 * The background of the panel.
 */
type Panel = "auto" | Color;
type Color = string;
/**
 * The words on the panel.
 */
type Text = "auto" | Color;
/**
 * The button for the next step.
 */
type PrimaryButton = "auto" | Color;
/**
 * Words on the panel that matter less.
 */
type SoftText = "auto" | Color;
/**
 * The background of what the agent replies.
 */
type Replies = "auto" | Color;
/**
 * The background that sliders move in.
 */
type SliderTrack = "auto" | Color;
/**
 * The line around the panel and its buttons.
 */
type Border = "auto" | Color;
/**
 * The background of the fields that you write in.
 */
type Fields = "auto" | Color;
/**
 * The words that you write, and those on buttons.
 */
type TextInFieldsAndOnButtons = "auto" | Color;
/**
 * The line around the fields that you write in.
 */
type BorderOfFields = "auto" | Color;
/**
 * The top of a button.
 */
type Buttons = "auto" | Color;
/**
 * The side of a button, which makes it look raised.
 */
type ButtonSide = "auto" | Color;
/**
 * The words on the primary button.
 */
type TextOnPrimaryButton = "auto" | Color;
/**
 * The background of the number of a comment.
 */
type Badge = "auto" | Color;
/**
 * The number on a badge.
 */
type TextOnABadge = "auto" | Color;
/**
 * The sign that something is done.
 */
type Success = "auto" | Color;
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
type Font = BuiltIn2 | Page1 | System | Serif | Mono;
type BuiltIn2 = "own";
type Page1 = "page";
type System = "system";
type Serif = "serif";
type Mono = "mono";
/**
 * The room between things and around them.
 */
type Spacing = number;
/**
 * How tall buttons and rows are.
 */
type ButtonHeight = number;
/**
 * Least size of a button, for touch.
 */
type TargetSize = number;
/**
 * Page: as round as the buttons of the page.
 */
type CornerRadiusFrom = BuiltIn3 | Page2;
type BuiltIn3 = "own";
type Page2 = "page";
/**
 * Of buttons and fields, when the radius is built-in (own).
 */
type CornerRadius = number;
/**
 * When the radius is built-in (own).
 */
type PanelCornerRadius = number;
/**
 * Of the panel. 0 is none.
 */
type Border1 = number;
/**
 * Of the panel. 0 is none.
 */
type Shadow = number;
/**
 * How far buttons stand out. 0 is flat.
 */
type ButtonDepth = number;
/**
 * Of the panel. Below 100 the page shines through.
 */
type Opacity = number;

/**
 * Values with a name. They are settings: what somebody sets overrides them. The rules of the values stand here once, for themes and for settings.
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
  accentColor?: AccentColor;
  surface?: Panel;
  onSurface?: Text;
  primary?: PrimaryButton;
  onSurfaceVariant?: SoftText;
  surfaceContainer?: Replies;
  sliderTrack?: SliderTrack;
  outline?: Border;
  input?: Fields;
  onInput?: TextInFieldsAndOnButtons;
  inputBorder?: BorderOfFields;
  button?: Buttons;
  buttonSide?: ButtonSide;
  onPrimary?: TextOnPrimaryButton;
  badge?: Badge;
  onBadge?: TextOnABadge;
  success?: Success;
  warning?: Warning;
  focusBorder?: Focus;
  mark?: Marks;
  textSize?: TextSize;
  font?: Font;
  spacing?: Spacing;
  buttonHeight?: ButtonHeight;
  targetSize?: TargetSize;
  radiusFrom?: CornerRadiusFrom;
  radius?: CornerRadius;
  panelRadius?: PanelCornerRadius;
  border?: Border1;
  shadow?: Shadow;
  buttonDepth?: ButtonDepth;
  opacity?: Opacity;
  [k: string]: unknown;
}
