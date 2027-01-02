export const longestDoubleTapMilliseconds = 500;

export interface Opening {
  readonly at: number;
  readonly key: DOMRect;
}

export function ignoreSecondTap(root: ShadowRoot, { at, key }: Opening, signal: AbortSignal): void {
  root.addEventListener(
    "click",
    (event) => {
      const { clientX: x, clientY: y } = event as MouseEvent;
      const isOnKey = x >= key.left && x <= key.right && y >= key.top && y <= key.bottom;
      if (isOnKey && performance.now() - at < longestDoubleTapMilliseconds) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    { capture: true, signal },
  );
}
