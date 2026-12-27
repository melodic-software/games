type Ask = (paint: () => void) => unknown;

/** Paints at most once a frame, and not at all while nobody can see it. */
export class Drawing {
  readonly #paint: () => void;
  readonly #ask: Ask;
  #isSeen = true;
  #isDue = false;
  #isAsked = false;

  constructor(paint: () => void, ask: Ask = (run) => requestAnimationFrame(run)) {
    this.#paint = paint;
    this.#ask = ask;
  }

  /** Something changed. Wishes made while hidden become one painting when it is seen again. */
  wish(): void {
    this.#isDue = true;
    this.#askOnce();
  }

  set isSeen(isSeen: boolean) {
    this.#isSeen = isSeen;
    this.#askOnce();
  }

  #askOnce(): void {
    if (this.#isDue && this.#isSeen && !this.#isAsked) {
      this.#isAsked = true;
      this.#ask(() => {
        this.#isAsked = false;
        if (this.#isDue && this.#isSeen) {
          this.#isDue = false;
          this.#paint();
        }
      });
    }
  }
}
