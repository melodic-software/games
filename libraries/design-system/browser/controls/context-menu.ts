import { openOnLongPress } from "../tooltips/long-press.ts";

export interface PointInWindow {
  readonly x: number;
  readonly y: number;
}
interface Given {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
  readonly open: (thing: HTMLElement, at?: PointInWindow) => boolean;
}

const thing = "[data-context-menu]";
const ownMenuOfBrowser = "input, textarea";

export const withContextMenu = (target: EventTarget | null): HTMLElement | undefined =>
  target instanceof Element && !target.closest(ownMenuOfBrowser)
    ? (target.closest<HTMLElement>(thing) ?? undefined)
    : undefined;
export const isMenuKey = ({ key, shiftKey }: KeyboardEvent): boolean =>
  key === "ContextMenu" || (key === "F10" && shiftKey);

/**
 * Hears a right-click, the menu key, Shift+F10 and a long press on everything that has
 * `data-context-menu`. `open` answers false where the thing has no action now. Elsewhere the browser keeps its own menu. Answers with a way to end it.
 */
export function hearContextMenus({ root, signal, open }: Given): () => void {
  root.addEventListener(
    "contextmenu",
    (event) => {
      if (!(event instanceof MouseEvent && event.target instanceof Element)) {
        return;
      }
      const { target, button, clientX: x, clientY: y } = event;
      const isByKey = button !== 2;
      const isForOpenMenu =
        target.closest("[role=menu]") !== null ||
        (isByKey && root.querySelector("[role=menu]") !== null);
      const found = withContextMenu(target);
      if (isForOpenMenu || (found && open(found, { x, y }))) {
        event.preventDefault();
      }
    },
    { signal },
  );
  root.addEventListener(
    "keydown",
    (event) => {
      if (event instanceof KeyboardEvent && isMenuKey(event)) {
        const found = withContextMenu(event.target);
        if (found && open(found)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    },
    { signal },
  );
  return openOnLongPress({ root, signal, find: withContextMenu, open });
}
