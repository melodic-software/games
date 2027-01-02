import type { PointInWindow } from "../placement/place-beside.ts";
import { openOnLongPress } from "../tooltips/long-press.ts";

interface Given {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
  readonly open: (thing: HTMLElement | undefined, at?: PointInWindow) => boolean;
}

const thing = "[data-context-menu]";
const ownMenuOfBrowser = "input, textarea, a[href]";

export const withContextMenu = (target: EventTarget | null): HTMLElement | undefined =>
  target instanceof Element && !target.closest(ownMenuOfBrowser)
    ? (target.closest<HTMLElement>(thing) ?? undefined)
    : undefined;
export const isMenuKey = ({ key, shiftKey }: KeyboardEvent): boolean =>
  key === "ContextMenu" || (key === "F10" && shiftKey);

function isOnSelectedText(root: ShadowRoot, target: Element): boolean {
  const [selected] = getSelection()?.getComposedRanges({ shadowRoots: [root] }) ?? [];
  if (!selected || selected.collapsed || selected.startContainer.getRootNode() !== root) {
    return false;
  }
  const range = new Range();
  range.setStart(selected.startContainer, selected.startOffset);
  range.setEnd(selected.endContainer, selected.endOffset);
  return range.toString().trim() !== "" && range.intersectsNode(target);
}

/**
 * Hears a right-click, the menu key, Shift+F10 and a long press on everything that has
 * `data-context-menu`. `open` answers false where the thing has no action now. The browser shows its
 * own menu only where it copies and pastes: in text fields, on links and on selected text. Elsewhere
 * a right-click leaves the focus where it is, and `open` is called also where it hits no such thing.
 * Answers with a way to end it.
 */
export function hearContextMenus({ root, signal, open }: Given): () => void {
  let isPressOnSelectedText = false;
  const isForBrowser = (target: Element): boolean =>
    target.closest(ownMenuOfBrowser) !== null || isPressOnSelectedText;
  root.addEventListener(
    "pointerdown",
    ({ target }) => {
      isPressOnSelectedText = target instanceof Element && isOnSelectedText(root, target);
    },
    { capture: true, signal },
  );
  root.addEventListener(
    "mousedown",
    (event) => {
      const { target } = event;
      const isRightClick = event instanceof MouseEvent && event.button === 2;
      if (isRightClick && target instanceof Element && !isForBrowser(target)) {
        event.preventDefault();
      }
    },
    { signal },
  );
  root.addEventListener(
    "contextmenu",
    (event) => {
      if (!(event instanceof MouseEvent && event.target instanceof Element)) {
        return;
      }
      const { target, button, clientX: x, clientY: y } = event;
      const isByKey = button !== 2;
      if (isByKey ? target.closest(ownMenuOfBrowser) : isForBrowser(target)) {
        return;
      }
      event.preventDefault();
      const isForOpenMenu =
        target.closest("[role=menu]") !== null ||
        (isByKey && root.querySelector("[role=menu]") !== null);
      const found = withContextMenu(target);
      if (!isForOpenMenu && (found || !isByKey)) {
        open(found, { x, y });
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
