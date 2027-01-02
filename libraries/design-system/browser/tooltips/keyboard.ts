import { hearFirst } from "./hear-first.ts";
import { controlWithFocus } from "./tooltip-text.ts";

interface Keyboard {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
  readonly reach: (control: HTMLElement) => void;
}

const keysThatMoveFocus: readonly string[] = [
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
];

export function followKeyboard({ root, signal, reach }: Keyboard): void {
  let moving: string | undefined;
  let isTabDown = false;

  function arriveAt(target: EventTarget | null): void {
    const control = controlWithFocus(target);
    if (control && target instanceof Element && target.matches(":focus-visible")) {
      reach(control);
    }
  }
  hearFirst({ root, signal }, "keydown", ({ key }) => {
    moving = keysThatMoveFocus.includes(key) ? key : undefined;
    isTabDown ||= key === "Tab";
  });
  addEventListener(
    "blur",
    () => {
      isTabDown = false;
      moving = undefined;
    },
    { signal },
  );
  hearFirst({ root, signal }, "pointerdown", () => {
    moving = undefined;
  });
  root.addEventListener("focusin", ({ target }) => moving && arriveAt(target), { signal });
  addEventListener(
    "keyup",
    ({ key, ctrlKey, altKey, metaKey }) => {
      const beganInAnotherFrame = key === "Tab" && !isTabDown && !(ctrlKey || altKey || metaKey);
      if (beganInAnotherFrame) {
        arriveAt(root.activeElement);
      }
      if (key === "Tab") {
        isTabDown = false;
      }
      if (key === moving) {
        moving = undefined;
      }
    },
    { signal, capture: true },
  );
}
