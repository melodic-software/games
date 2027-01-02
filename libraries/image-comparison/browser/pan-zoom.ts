import { clamp, isStill, type PartsScreen } from "@melodic-software/design-system";

import type { Look, Spot } from "./view-modes/lens.ts";

export const closest = 8;
const whole: Look = { x: 0.5, y: 0.5, zoom: 1 };
const pace = 0.3;
const nearEnough = 0.0008;
const stillWholeBelow = 1.001;
const zoomLikeOneShift = 10;

function kept({ x, y, zoom, isOverscrolled }: Look, isLoose: boolean): Look {
  const near = clamp(zoom, 1, closest);
  const fromEdge = isOverscrolled ? Math.max(0, 1.5 / near - 1) : 0.5 / near;
  const half = isLoose ? 0 : fromEdge;
  const spot = { x: clamp(x, half, 1 - half), y: clamp(y, half, 1 - half) };
  return { ...spot, zoom: near, isOverscrolled };
}

/** What the pictures need of the screen around them: its host, and a way to wear their styles. */
export type Surroundings = Pick<PartsScreen, "host" | "wear">;

/** One look shared by all pictures, so that zooming one zooms every other at the same spot. */
export class Looking {
  #goal = whole;
  #now = whole;
  #isMoving = false;
  readonly #listeners: ((look: Look) => void)[] = [];
  /** Where these pictures are looked at. */
  readonly screen: Surroundings;
  /** Things that turn may be dragged without coming closer first. */
  isLoose = false;

  constructor(screen: Surroundings) {
    this.screen = screen;
  }

  get now(): Look {
    return this.#now;
  }

  get goal(): Look {
    return this.#goal;
  }

  /** Answers with a way to stop hearing of it. */
  onChange(listener: (look: Look) => void): () => void {
    this.#listeners.push(listener);
    return () => {
      const place = this.#listeners.indexOf(listener);
      if (place >= 0) {
        this.#listeners.splice(place, 1);
      }
    };
  }

  /** Follows the hand at once. */
  put(look: Look): void {
    this.#goal = kept(look, this.isLoose);
    this.#now = this.#goal;
    this.#tell();
  }

  /** Glides there. */
  moveTo(look: Look): void {
    this.#goal = kept(look, this.isLoose);
    if (isStill(this.screen.host)) {
      this.#now = this.#goal;
      this.#tell();
    } else if (!this.#isMoving) {
      this.#isMoving = true;
      requestAnimationFrame(this.#glide);
    }
  }

  /** Zooms and keeps this spot of the picture under the hand. */
  zoomAt(factor: number, held: Spot = this.#goal): void {
    const { x, y, zoom, isOverscrolled } = this.#goal;
    const next = clamp(zoom * factor, 1, closest);
    const share = zoom / next;
    const spot = { x: held.x + (x - held.x) * share, y: held.y + (y - held.y) * share };
    this.moveTo({ ...spot, zoom: next, isOverscrolled });
  }

  slide(right: number, down: number, start = this.#goal): void {
    const { x, y, zoom } = start;
    this.moveTo({ ...start, x: x + right / zoom, y: y + down / zoom });
  }

  get isWhole(): boolean {
    return this.#goal.zoom < stillWholeBelow;
  }

  showWhole(): void {
    this.moveTo(whole);
  }

  /** Another set of pictures starts with the whole picture, at once. */
  startAgain(): void {
    this.put(whole);
  }

  readonly #glide = (): void => {
    const [now, goal] = [this.#now, this.#goal];
    const away =
      Math.abs(goal.x - now.x) +
      Math.abs(goal.y - now.y) +
      Math.abs(goal.zoom - now.zoom) / zoomLikeOneShift;
    const share = away < nearEnough ? 1 : pace;
    this.#now = {
      x: now.x + (goal.x - now.x) * share,
      y: now.y + (goal.y - now.y) * share,
      zoom: now.zoom + (goal.zoom - now.zoom) * share,
      isOverscrolled: goal.isOverscrolled,
    };
    this.#isMoving = share < 1;
    this.#tell();
    if (this.#isMoving) {
      requestAnimationFrame(this.#glide);
    }
  };

  #tell(): void {
    for (const listener of this.#listeners) {
      listener(this.#now);
    }
  }
}
