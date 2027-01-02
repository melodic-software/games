import { actionFor, type Holder, isHolder, isPressHeard, type KeyAction } from "./key-actions.ts";

const toldBy = (target: EventTarget | null | undefined): Holder | undefined => {
  const told = target instanceof HTMLElement ? target.dataset["focus"] : undefined;
  return isHolder(told) ? told : undefined;
};
function holderOf(target: EventTarget | null | undefined): Holder {
  if (!(target instanceof HTMLElement)) {
    return "nothing";
  }
  const told = toldBy(target);
  if (told) {
    return told;
  }
  const role = target.getAttribute("role");
  const isChoice =
    role === "radio" || target.matches("input:is([type='radio'], [type='checkbox'])");
  if (isChoice) {
    return "choice";
  }
  const isTyping =
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLInputElement;
  if (isTyping) {
    return "writing";
  }
  if (role === "slider") {
    return "slider";
  }
  return target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement
    ? "button"
    : "nothing";
}

const isHostOfHiddenFocus = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target === document.activeElement &&
  target !== document.body &&
  target.shadowRoot === null &&
  target.tabIndex < 0 &&
  !target.hasAttribute("tabindex") &&
  !target.isContentEditable;

interface Listener {
  readonly root: ShadowRoot;
  readonly hearsInTurn: boolean;
  readonly takes: (event: KeyboardEvent) => boolean;
}
const openSheet = "dialog[open], .menu";
const listeners = new Set<Listener>();
const keepers = new Map<ShadowRoot, { readonly hearsInTurn: boolean }>();

const seenScreens = (): (ShadowRoot | null)[] =>
  [...document.querySelectorAll("[data-screen]:not([hidden])")].map(({ shadowRoot }) => shadowRoot);
const hasSheet = (root: ShadowRoot | null): boolean => Boolean(root?.querySelector(openSheet));

function offer(event: KeyboardEvent, asked: Iterable<Listener>): void {
  const [keeper] = [...keepers.keys()].slice(-1);
  const isUnderSheet = (keeper ? [keeper] : seenScreens()).some(hasSheet);
  [...asked].some(({ root, hearsInTurn, takes }) => {
    const isResting = hearsInTurn ? hasSheet(root) : isUnderSheet;
    return !isResting && (!keeper || root === keeper) && takes(event);
  });
}
const allOf = (which: (listener: Listener) => boolean): Listener[] => [...listeners].filter(which);

function stopOutside(event: KeyboardEvent, keeper: ShadowRoot): void {
  if (!event.composedPath().includes(keeper)) {
    event.stopImmediatePropagation();
  }
}
function offerToAll(event: KeyboardEvent): void {
  const [last] = [...keepers].slice(-1);
  if (last && !last[1].hearsInTurn) {
    stopOutside(event, last[0]);
  }
  offer(
    event,
    allOf(({ hearsInTurn }) => !hearsInTurn),
  );
}
let heldBack: KeyboardEvent | undefined;
function hear(event: KeyboardEvent): void {
  heldBack = keepers.size === 0 && isHostOfHiddenFocus(event.target) ? event : undefined;
  if (!heldBack) {
    offerToAll(event);
  }
}
function hearLetGo(event: KeyboardEvent): void {
  const isLeft = toldBy(event.target) !== undefined && !event.defaultPrevented;
  if (event === heldBack && (isLeft || !isHostOfHiddenFocus(event.target))) {
    offerToAll(event);
  }
}
function startHearing(): void {
  addEventListener("keydown", hear, { capture: true });
  addEventListener("keydown", hearLetGo);
}

function stopInTurn(root: ShadowRoot, signal: AbortSignal): void {
  const hearLast = (event: KeyboardEvent): void => {
    if ([...keepers.keys()].at(-1) === root) {
      offer(
        event,
        allOf((listener) => listener.root === root),
      );
      stopOutside(event, root);
    }
  };
  addEventListener("keydown", hearLast, { capture: true, signal });
}

/**
 * For a part with a closed shadow root. A screen of the page cannot see what has the focus in there, so
 * it would leave every key to the part. With this, it takes those that the part does not need.
 */
export function tellFocus(root: ShadowRoot): void {
  const { dataset } = root.host as HTMLElement;
  root.addEventListener("focusin", ({ target }) => {
    dataset["focus"] = holderOf(target);
  });
  root.addEventListener("focusout", () => {
    delete dataset["focus"];
  });
}

/**
 * Gives every key to one screen. The page and the other screens hear none until this is over. When
 * several screens ask for this, the last one has the keys, and then the one before it. In turn,
 * whoever began to listen before this still hears a key first.
 */
export function keepKeysIn(root: ShadowRoot, hearsInTurn: boolean): () => void {
  const over = new AbortController();
  if (hearsInTurn) {
    stopInTurn(root, over.signal);
  } else {
    startHearing();
  }
  keepers.delete(root);
  keepers.set(root, { hearsInTurn });
  return () => {
    over.abort();
    keepers.delete(root);
  };
}

function heardBy(actions: readonly KeyAction[]) {
  let held: { readonly key: string; readonly letGo: () => void } | undefined;
  const release = (): void => {
    held?.letGo();
    held = undefined;
  };
  return {
    release,
    takes(event: KeyboardEvent): boolean {
      const [target] = event.composedPath();
      const action = actionFor(event, holderOf(target), actions);
      if (!action || event.altKey) {
        return false;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (isPressHeard(action, event.repeat)) {
        if (action.letGo) {
          release();
          held = { key: event.key.toLowerCase(), letGo: action.letGo };
        }
        action.press(event);
      }
      return true;
    },
    letGo({ key }: KeyboardEvent): void {
      if (held?.key === key.toLowerCase()) {
        release();
      }
    },
  };
}

interface Hearing extends Pick<Listener, "root" | "hearsInTurn"> {
  readonly actions: readonly KeyAction[];
}

/** Takes these keys before the page or the game under it hears them, and leaves all others alone. */
export function listenForKeys({ root, hearsInTurn, actions }: Hearing): () => void {
  const over = new AbortController();
  const { signal } = over;
  const { takes, letGo, release } = heardBy(actions);
  const listener: Listener = { root, hearsInTurn, takes };
  if (hearsInTurn) {
    addEventListener("keydown", (event) => offer(event, [listener]), { capture: true, signal });
  } else {
    startHearing();
  }
  listeners.add(listener);
  addEventListener("keyup", letGo, { capture: true, signal });
  addEventListener("blur", release, { signal });
  return () => {
    release();
    listeners.delete(listener);
    over.abort();
  };
}

export function listenWithin(node: HTMLElement, actions: readonly KeyAction[]): void {
  const { takes, letGo, release } = heardBy(actions);
  node.addEventListener("keydown", takes);
  node.addEventListener("keyup", letGo);
  node.addEventListener("focusout", release);
}
