import { actionFor, type Holder, isPressHeard, type KeyAction } from "./key-actions.ts";

function holderOf(target: EventTarget | undefined): Holder {
  if (!(target instanceof HTMLElement)) {
    return "nothing";
  }
  const role = target.getAttribute("role") ?? "";
  const isTyping =
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLInputElement;
  if (isTyping) {
    return "writing";
  }
  if (role === "slider" || role === "radio") {
    return role === "slider" ? "slider" : "choice";
  }
  return target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement
    ? "button"
    : "nothing";
}

interface Listener {
  readonly root: ShadowRoot;
  readonly takes: (event: KeyboardEvent) => boolean;
}
const openSheet = "dialog[open], .menu";
const listeners = new Set<Listener>();
const keepers = new Set<ShadowRoot>();

const seenScreens = (): (ShadowRoot | null)[] =>
  [...document.querySelectorAll("[data-screen]:not([hidden])")].map(({ shadowRoot }) => shadowRoot);

function hear(event: KeyboardEvent): void {
  const keeper = [...keepers].at(-1);
  if (keeper && !event.composedPath().includes(keeper)) {
    event.stopImmediatePropagation();
  }
  const isUnderSheet = (keeper ? [keeper] : seenScreens()).some((root) =>
    root?.querySelector(openSheet),
  );
  if (!isUnderSheet) {
    [...listeners].some(({ root, takes }) => (!keeper || root === keeper) && takes(event));
  }
}
const startHearing = (): void => addEventListener("keydown", hear, { capture: true });

/**
 * Gives every key to one screen. The page and the other screens hear none until this is over. When
 * several screens ask for this, the last one has the keys, and then the one before it.
 */
export function keepKeysIn(root: ShadowRoot): () => void {
  startHearing();
  keepers.delete(root);
  keepers.add(root);
  return () => {
    keepers.delete(root);
  };
}

/** Takes these keys before the page or the game under it hears them, and leaves all others alone. */
export function listenForKeys(root: ShadowRoot, actions: readonly KeyAction[]): () => void {
  const over = new AbortController();
  const { signal } = over;
  let held: { readonly key: string; readonly letGo: () => void } | undefined;
  const release = (): void => {
    held?.letGo();
    held = undefined;
  };
  const listener: Listener = {
    root,
    takes(event) {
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
  };
  startHearing();
  listeners.add(listener);
  addEventListener(
    "keyup",
    ({ key }) => {
      if (held?.key === key.toLowerCase()) {
        release();
      }
    },
    { capture: true, signal },
  );
  addEventListener("blur", release, { signal });
  return () => {
    release();
    listeners.delete(listener);
    over.abort();
  };
}
