import {
  type Comfort,
  comfort,
  keepComfortable,
} from "../accessibility-settings/accessibility-settings.ts";
import { make } from "../dom/element.ts";
import { focusedIn } from "../dom/shadow-root.ts";
import type { KeyAction } from "../keyboard-shortcuts/key-actions.ts";
import { keepKeysIn, listenForKeys } from "../keyboard-shortcuts/listen-for-keys.ts";
import { Drawing } from "../repaint-scheduler.ts";
import { openTips } from "../tooltips/tooltip.ts";
import { wardrobe } from "./stylesheet-loader.ts";

interface Given {
  readonly name: string;
  readonly styles?: readonly string[];
  readonly isOnTop?: boolean;
  readonly hearsInTurn?: boolean;
}

/** A layer of parts over a page. Neither can disturb the styles or the keys of the other. */
export interface PartsScreen {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly comfort: Comfort;
  readonly isShown: boolean;
  /** Settled when the letters and all styles are there. Nothing is seen before that. */
  readonly ready: Promise<void>;
  add(...nodes: readonly Node[]): void;
  /** For a part that brings its own styles. They come once, and before those of the page. */
  wear(styles: string): void;
  /** A drawing that rests while this screen is hidden, or after the page has thrown it out. */
  drawing(paint: () => void): Drawing;
  /** Takes these keys for as long as the screen is there. Answers with a way to give them back. */
  listen(actions: readonly KeyAction[]): () => void;
  /** While this is on, the page and the other screens hear no key. */
  keepKeys(isKept: boolean): void;
  show(): void;
  hide(): void;
  remove(): void;
}

const keptInside = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "mousedown",
  "mousemove",
  "mouseup",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "touchstart",
  "touchmove",
  "touchend",
  "keydown",
  "keypress",
];

function giveKeyboardBack(event: Event): void {
  const [pressed] = event.composedPath();
  const isMouse = event instanceof MouseEvent && event.detail > 0;
  const button = pressed instanceof Element && pressed.closest("button");
  if (isMouse && button && focusedIn(button) === button) {
    button.blur();
  }
}

function onNewColorScheme(tell: () => void): () => void {
  const isLight = matchMedia("(prefers-color-scheme: light)");
  isLight.addEventListener("change", tell);
  return () => isLight.removeEventListener("change", tell);
}

export function openScreen(given: Given): PartsScreen {
  const { name, styles = [], isOnTop = false, hearsInTurn = false } = given;
  const host = make("div", { "data-screen": name, "data-on-top": isOnTop });
  const root = host.attachShadow({ mode: "open" });
  const drawings: Drawing[] = [];
  const endings = [keepComfortable(host)];
  const { wear, allOn } = wardrobe(root, styles);
  let giveKeysBack: (() => void) | undefined;

  for (const kind of keptInside) {
    host.addEventListener(kind, (event) => event.stopPropagation());
  }
  root.addEventListener("click", giveKeyboardBack);
  endings.push(openTips(root));
  endings.push(
    onNewColorScheme(() => {
      for (const drawing of drawings) {
        drawing.wish();
      }
    }),
  );
  host.style.visibility = "hidden";
  const uncover = (): void => {
    host.style.visibility = "";
  };
  document.body.append(host);
  allOn().then(uncover, uncover);

  function tell(isSeen: boolean): void {
    host.hidden = !isSeen;
    for (const drawing of drawings) {
      drawing.isSeen = isSeen;
    }
  }
  return {
    host,
    root,
    comfort,
    wear,
    get ready() {
      return allOn();
    },
    get isShown() {
      return !host.hidden;
    },
    add: (...nodes) => root.append(...nodes),
    drawing(paint) {
      const drawing = new Drawing(() => {
        if (host.isConnected) {
          paint();
        }
      });
      drawing.isSeen = !host.hidden;
      drawings.push(drawing);
      return drawing;
    },
    listen(actions) {
      const quiet = listenForKeys({ root, hearsInTurn, actions });
      endings.push(quiet);
      return quiet;
    },
    keepKeys(isKept) {
      giveKeysBack?.();
      giveKeysBack = isKept ? keepKeysIn(root, hearsInTurn) : undefined;
    },
    show: () => tell(true),
    hide: () => tell(false),
    remove() {
      for (const end of endings) {
        end();
      }
      giveKeysBack?.();
      tell(false);
      host.remove();
    },
  };
}
