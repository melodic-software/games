import { longestDoubleTapMilliseconds } from "../../second-tap.ts";

/** Tells whether a key of this area is held down, and when its click has come or can no longer come. */
export function pressesIn(area: HTMLElement, over: () => void) {
  let press: PromiseWithResolvers<void> | undefined;
  let hearing = new AbortController();

  function begin(key: HTMLElement): void {
    hearing.abort();
    hearing = new AbortController();
    press?.resolve();
    const mine = Promise.withResolvers<void>();
    press = mine;
    const { signal } = hearing;
    const whileDown = new AbortController();
    const isDown = { signal: AbortSignal.any([signal, whileDown.signal]) };
    const root = area.getRootNode();
    function end(): void {
      if (press === mine) {
        press = undefined;
        hearing.abort();
        mine.resolve();
        setTimeout(over);
      }
    }
    function awaitClick(): void {
      whileDown.abort();
      setTimeout(end, longestDoubleTapMilliseconds);
    }
    function endOutside(event: Event): void {
      if (!event.composedPath().includes(key)) {
        end();
      }
    }
    area.addEventListener("click", end, { signal });
    key.addEventListener("blur", end, { signal });
    root.addEventListener("pointerup", awaitClick, isDown);
    root.addEventListener("keyup", awaitClick, isDown);
    root.addEventListener("pointermove", endOutside, isDown);
    root.addEventListener("pointerleave", end, isDown);
    root.addEventListener("pointercancel", end, isDown);
  }
  function hear({ target }: Event): void {
    const key = target instanceof Element ? target.closest("button") : null;
    if (key) {
      begin(key);
    }
  }
  area.addEventListener("pointerdown", hear);
  area.addEventListener("keydown", (event) => {
    if (event.key === " " && !event.repeat) {
      hear(event);
    }
  });
  return {
    isUnderWay: (): boolean => press !== undefined,
    async ended(): Promise<void> {
      while (press) {
        await press.promise;
      }
    },
  };
}
