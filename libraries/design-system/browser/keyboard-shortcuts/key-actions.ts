/** One thing the keyboard can do. The list of keys that a person reads is made from the same table. */
export interface KeyAction {
  /** As KeyboardEvent.key says it. Letters are small; Control and Shift go in front: Control+Shift+z. */
  readonly keys: readonly string[];
  /** How the keys are written for a person. */
  readonly shown: string;
  readonly does: string;
  readonly group: string;
  /** Left out, the key always works. */
  readonly isReady?: () => boolean;
  readonly press: (event: KeyboardEvent) => void;
  /** For a key that does something only while it is down. */
  readonly letGo?: () => void;
  /** Goes on while the key is down, such as one step after the other. Left out, one press does it once. */
  readonly repeats?: boolean;
}
interface Press {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}
/** What has the keyboard: a place to write, a control with keys of its own, or neither. */
export type Holder = "writing" | "slider" | "choice" | "button" | "nothing";

const ownKeys: Readonly<Record<Holder, RegExp>> = {
  writing: /^(?!Control\+(s|Enter)$)/,
  slider: /^(Shift\+)?(Arrow.+|Page.+|Home|End|Enter|Delete|Backspace|[0-9.,-])$/,
  choice: /^(Arrow.+|Enter| )$/,
  button: /^(Enter| )$/,
  nothing: /^$/,
};

export const isHolder = (name: string | undefined): name is Holder =>
  name !== undefined && Object.hasOwn(ownKeys, name);

function nameOfPress({ key, ctrlKey, metaKey, shiftKey }: Press): string {
  const isLetter = /^[a-z]$/i.test(key);
  const isShifted = shiftKey && (isLetter || key.length > 1);
  const name = isLetter ? key.toLowerCase() : key;
  return `${ctrlKey || metaKey ? "Control+" : ""}${isShifted ? "Shift+" : ""}${name}`;
}

/** The action a key stands for now. None when the control in use needs that key itself. */
export function actionFor(
  press: Press,
  holder: Holder,
  actions: readonly KeyAction[],
): KeyAction | undefined {
  const name = nameOfPress(press);
  return ownKeys[holder].test(name)
    ? undefined
    : actions.find(({ keys, isReady = () => true }) => keys.includes(name) && isReady());
}

/** Whether a press counts. The keyboard sends the same one again and again while the key is down. */
export const isPressHeard = (action: KeyAction, isSentAgain: boolean): boolean =>
  !isSentAgain || Boolean(action.repeats);
