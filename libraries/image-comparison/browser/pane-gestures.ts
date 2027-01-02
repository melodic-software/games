import type { Looking } from "./pan-zoom.ts";
import type { Pane } from "./pane.ts";
import type { Look, Spot } from "./view-modes/lens.ts";

interface Doing {
  readonly looking: Looking;
  readonly point: (pane: Pane, spot: Spot | undefined) => void;
  readonly click: (pane: Pane, spot: Spot) => void;
  readonly startIn: (pane: Pane) => Look;
}

const shortestDrag = 4;
const closer = 3;
const zoomPerWheelPixel = -0.0018;

const isOnButton = ({ target }: Event): boolean =>
  target instanceof Element && target.closest("button") !== null;

/** What a hand does on one picture: point, click, drag, turn the wheel. */
export function listenToPicture(pane: Pane, { looking, point, click, startIn }: Doing): void {
  const { node } = pane;
  node.addEventListener("pointermove", (event) =>
    point(pane, pane.sharedSpotAt(event.clientX, event.clientY)),
  );
  node.addEventListener("pointerleave", () => point(pane, undefined));
  node.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const by = Math.exp(event.deltaY * zoomPerWheelPixel);
      looking.zoomAt(by, pane.sharedSpotAt(event.clientX, event.clientY));
    },
    { passive: false },
  );
  node.addEventListener("dblclick", (event) => {
    if (isOnButton(event)) {
      return;
    }
    if (looking.isWhole) {
      looking.zoomAt(closer, pane.sharedSpotAt(event.clientX, event.clientY));
    } else {
      looking.showWhole();
    }
  });
  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || isOnButton(event)) {
      return;
    }
    node.setPointerCapture(event.pointerId);
    const start = startIn(pane);
    let isDragged = false;
    const move = (moved: PointerEvent): void => {
      const [right, down] = [moved.clientX - event.clientX, moved.clientY - event.clientY];
      isDragged ||= Math.hypot(right, down) > shortestDrag;
      if (isDragged && (start.zoom > 1 || start.isOverscrolled || looking.isLoose)) {
        const share = pane.shareOf(right, down);
        node.classList.add("held");
        looking.put({ ...start, x: start.x - share.x, y: start.y - share.y });
      }
    };
    const release = (): void => {
      node.classList.remove("held");
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", release);
      node.removeEventListener("pointercancel", release);
      if (!isDragged) {
        click(pane, pane.spotAt(event.clientX, event.clientY));
      }
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", release);
    node.addEventListener("pointercancel", release);
  });
}
