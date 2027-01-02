import { nativeControls } from "../../dom/native-controls.ts";
import { focusedIn } from "../../dom/shadow-root.ts";

interface Hand {
  readonly take?: (event: PointerEvent) => void;
  readonly move: (pixelsRight: number, event: PointerEvent) => void;
  readonly release: () => void;
}

/** Follows a hand until it lets go. Then the page has the keyboard again, unless it was here before. */
export function followDrag(node: HTMLElement, { take, move, release }: Hand): () => void {
  const over = new AbortController();
  const { signal } = over;
  node.addEventListener(
    "pointerdown",
    (event) => {
      const { target } = event;
      const control = target instanceof Element ? target.closest(nativeControls) : null;
      const isOfOther = control !== null && control !== node && node.contains(control);
      if (event.button !== 0 || isOfOther) {
        return;
      }
      event.preventDefault();
      const hadKeyboard = focusedIn(node) === node;
      node.focus({ preventScroll: true });
      node.setPointerCapture(event.pointerId);
      node.classList.add("held");
      let last = event.clientX;
      take?.(event);
      const follow = (moved: PointerEvent): void => {
        const pixelsRight = moved.clientX - last;
        last = moved.clientX;
        move(pixelsRight, moved);
      };
      const letGo = (): void => {
        node.classList.remove("held");
        node.removeEventListener("pointermove", follow);
        node.removeEventListener("pointerup", letGo);
        node.removeEventListener("pointercancel", letGo);
        if (!hadKeyboard) {
          node.blur();
        }
        release();
      };
      node.addEventListener("pointermove", follow, { signal });
      node.addEventListener("pointerup", letGo, { signal });
      node.addEventListener("pointercancel", letGo, { signal });
    },
    { signal },
  );
  return () => over.abort();
}
