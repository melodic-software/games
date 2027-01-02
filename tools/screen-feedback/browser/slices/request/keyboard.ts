interface Acts {
  readonly isAside: () => boolean;
  readonly close: () => boolean;
  readonly pick: (index: number) => boolean;
  readonly compare: (isBefore: boolean) => boolean;
}

export const isTextField = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.matches("textarea, input:not([type='radio'], [type='checkbox'])");
const isWriting = ({ target }: Event): boolean => isTextField(target);
const isShortcut = ({ ctrlKey, metaKey, altKey }: KeyboardEvent): boolean =>
  ctrlKey || metaKey || altKey;
const isForCompare = ({ key }: KeyboardEvent): boolean => key.toLowerCase() === "b";

export function hearKeyboard(
  nodes: readonly HTMLElement[],
  { isAside, close, pick, compare }: Acts,
): void {
  let isHeld = false;
  function act(event: KeyboardEvent): boolean {
    if (event.key === "Escape") {
      return close();
    }
    if (isShortcut(event) || event.repeat || isWriting(event)) {
      return false;
    }
    if (isForCompare(event)) {
      isHeld = compare(true);
      return isHeld;
    }
    return /^[1-9]$/.test(event.key) && pick(Number(event.key) - 1);
  }
  function release(): void {
    if (isHeld) {
      isHeld = false;
      compare(false);
    }
  }
  for (const node of nodes) {
    node.addEventListener("keydown", (event) => {
      if (!isAside() && act(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    });
    node.addEventListener("keyup", (event) => {
      if (isForCompare(event)) {
        release();
      }
    });
    node.addEventListener("focusout", release);
  }
}
