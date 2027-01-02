import { clamp, isStill, make, tokenOf, unitOf } from "@melodic-software/design-system";

import { arrange, type Place, type Room } from "./arrange.ts";
import type { Looking } from "./pan-zoom.ts";
import { type ComparedPicture, type Mark, Pane } from "./pane.ts";
import { listenToPicture } from "./pane-gestures.ts";
import { word } from "./strings.ts";
import type { Lens, Look, Spot } from "./view-modes/lens.ts";
import { plainLens } from "./view-modes/lenses.ts";

const styles = new URL("./image-comparison.css", import.meta.url).href;

interface Given {
  readonly looking: Looking;
  readonly choose: (name: string, spot: Spot) => void;
  readonly matched: () => void;
  readonly isBare?: boolean;
  readonly isEven?: boolean;
  readonly hasOverscroll?: boolean;
}
export interface Shown {
  /** Names of the pictures to show, in order. */
  readonly names: readonly string[];
  /** The one that is being judged. */
  readonly chosen?: string | undefined;
  /** The one that gets the most room when they cannot all be large. */
  readonly largest?: string | undefined;
  readonly marks: ReadonlyMap<string, Mark>;
}

const gapInUnits = 0.25;
const nearFrom = 1.02;
const matchedZoom = 2.6;
const windowForTurning = 1.4;
const middle: Spot = { x: 0.5, y: 0.5 };

/** The dark table that pictures lie on. All of them are looked at in the same place at once. */
export class PictureTable {
  readonly node = make("section", {
    class: "table takes-hands",
    "aria-label": word("pictures.title"),
  });
  readonly #given: Given;
  readonly #known = new Map<string, readonly Pane[]>();
  readonly #stops: (() => void)[] = [];
  #panes: readonly Pane[] = [];
  #sizes = new Map<string, Room>();
  #shown: Shown = { names: [], marks: new Map() };
  #lens = plainLens;
  #isNear = false;
  #waiting: string[] = [];
  #aim: Spot = middle;

  constructor(given: Given) {
    this.#given = given;
    this.node.classList.toggle("bare", given.isBare ?? false);
    given.looking.screen.wear(styles);
    const stopLooking = given.looking.onChange((look) => {
      const isNear = look.zoom > nearFrom;
      if (isNear !== this.#isNear) {
        this.#isNear = isNear;
        this.#lay(false);
      }
      if (this.isMatched && given.looking.isWhole) {
        this.stopMatching();
        given.matched();
      }
      for (const pane of this.#seen) {
        pane.look(look);
      }
    });
    const seen = new ResizeObserver(() => this.#lay(false));
    seen.observe(this.node);
    this.#stops.push(stopLooking, () => seen.disconnect());
  }

  dispose(): void {
    for (const stop of this.#stops.splice(0)) {
      stop();
    }
  }

  /**
   * Puts another set of pictures on the table. What lay there before under the same name of the set
   * is still loaded.
   */
  hang(set: string, pictures: readonly ComparedPicture[]): void {
    this.stopMatching();
    this.#sizes = new Map(pictures.map(({ name, width, height }) => [name, { width, height }]));
    const before = this.#known.get(set) ?? [];
    this.#panes = pictures.map(
      (picture) => before.find((pane) => pane.isOf(picture)) ?? this.#paneOf(picture),
    );
    this.#known.set(set, this.#panes);
    this.#given.looking.startAgain();
    this.wear(plainLens);
  }

  show(shown: Shown): void {
    this.#shown = shown;
    this.#lay(true);
  }

  /** How much of the height of a room pictures would take, when they get all of it. */
  heightIn(room: Room, shown: Shown): number {
    const places = this.#arrangeIn(room, shown);
    const top = Math.min(...places.map((place) => place.top));
    return places.length > 0 ? Math.max(...places.map((one) => one.top + one.height)) - top : 0;
  }

  /** Whether the pictures are looked at from so near that their windows take all the room. */
  get isNear(): boolean {
    return this.#isNear;
  }

  /** Moves the pictures as a drag does, by shares of their windows. */
  slide(right: number, down: number): void {
    const [pane] = this.#seen;
    this.#given.looking.slide(right, down, pane && this.#startIn(pane));
  }

  /** Where a spot of a picture is in the window of the browser now. Undefined if it is not seen. */
  placeOf(name: string, spot: Spot): Spot | undefined {
    return this.#seen.find((pane) => pane.name === name)?.placeOf(spot);
  }

  /** The zoom at which one pixel of a picture takes one pixel of the window. */
  fullSizeOf(name: string): number {
    const { clientWidth: width, clientHeight: height } = this.node;
    const places = this.#arrangeIn({ width, height }, this.#shown, true);
    const place = places[this.#seen.findIndex((pane) => pane.name === name)];
    const size = this.#sizes.get(name);
    return place?.picture && size ? size.width / place.picture.width : 1;
  }

  get lens(): Lens {
    return this.#lens;
  }

  wear(lens: Lens): void {
    const { looking } = this.#given;
    const isTurning = lens.turns ?? false;
    if (isTurning !== looking.isLoose) {
      looking.isLoose = isTurning;
      looking.startAgain();
    }
    this.#lens = lens;
    for (const pane of this.#panes) {
      void pane.wear(lens);
    }
    this.#lay(false);
  }

  /** The picture whose spot is asked for now. */
  get matching(): string | undefined {
    return this.#waiting[0];
  }

  get isMatched(): boolean {
    return this.node.dataset["matched"] !== undefined;
  }

  startMatching(): void {
    this.stopMatching();
    this.#waiting = [...this.#shown.names];
    this.#aim = middle;
    this.node.dataset["matching"] = "";
  }

  stopMatching(): void {
    this.#waiting = [];
    delete this.node.dataset["matching"];
    delete this.node.dataset["matched"];
    for (const pane of this.#panes) {
      pane.matched = undefined;
      pane.cross(undefined);
    }
    this.#given.looking.startAgain();
  }

  /** Moves the ring over the picture that is asked for now, in shares of that picture. */
  aimBy(right: number, down: number): void {
    const { x, y } = this.#aim;
    this.#aim = { x: clamp(x + right, 0, 1), y: clamp(y + down, 0, 1) };
    this.#asked?.cross(this.#aim);
  }

  /** Takes the spot under the ring. The next picture starts from the same one. */
  takeAim(): void {
    const pane = this.#asked;
    if (pane) {
      pane.cross(undefined);
      this.#take(pane, this.#aim);
      this.#asked?.cross(this.#aim);
    }
  }

  get #asked(): Pane | undefined {
    return this.#panes.find(({ name }) => name === this.matching);
  }

  #take(pane: Pane, spot: Spot): void {
    pane.matched = spot;
    this.#waiting = this.#waiting.filter((name) => name !== pane.name);
    this.#finishMatching();
  }

  get #seen(): readonly Pane[] {
    return this.#panes.filter(({ name }) => this.#shown.names.includes(name));
  }

  #startIn(pane: Pane): Look {
    const { looking, hasOverscroll } = this.#given;
    return hasOverscroll && !looking.isLoose
      ? { ...pane.lookNow, isOverscrolled: true }
      : looking.goal;
  }

  #paneOf(picture: ComparedPicture): Pane {
    const pane = new Pane(picture);
    listenToPicture(pane, {
      looking: this.#given.looking,
      startIn: (held) => this.#startIn(held),
      point: (from, spot) => {
        for (const other of this.#seen.filter((one) => one !== from)) {
          other.cross(spot);
        }
      },
      click: (clicked, spot) => {
        if (this.#waiting.includes(clicked.name)) {
          this.#take(clicked, spot);
        } else {
          this.#given.choose(clicked.name, spot);
        }
      },
    });
    return pane;
  }

  #finishMatching(): void {
    if (this.#waiting.length === 0) {
      delete this.node.dataset["matching"];
      this.node.dataset["matched"] = "";
      this.#given.looking.moveTo({ x: 0.5, y: 0.5, zoom: matchedZoom });
    }
    this.#given.matched();
  }

  #arrangeIn(
    room: Room,
    { names, chosen, largest = chosen }: Shown,
    isFilling = (this.#isNear || this.#given.isEven === true) && !this.#lens.turns,
  ): Place[] {
    const panes = this.#panes.filter(({ name }) => names.includes(name));
    return arrange({
      room,
      aspects: panes.map(({ name }) => {
        const size = this.#sizes.get(name);
        const own = size ? size.width / size.height : 1;
        return this.#lens.turns ? windowForTurning : own;
      }),
      gap: gapInUnits * unitOf(this.node),
      chosen: panes.findIndex(({ name }) => name === largest),
      isFilling,
    });
  }

  #lay(isGliding: boolean): void {
    if (!this.node.isConnected) {
      return;
    }
    const { chosen, marks } = this.#shown;
    const panes = this.#seen;
    const old = new Map(
      (isGliding ? panes : []).map(({ node }) => [node, node.getBoundingClientRect()]),
    );
    const isSame =
      this.node.childElementCount === panes.length &&
      panes.every(({ node }, index) => node === this.node.children[index]);
    if (!isSame) {
      this.node.replaceChildren(...panes.map(({ node }) => node));
    }
    const { clientWidth: width, clientHeight: height } = this.node;
    const places = this.#arrangeIn({ width, height }, this.#shown);
    panes.forEach((pane, index) => {
      const place = places[index];
      if (place) {
        pane.put(place);
        pane.say(pane.name === chosen, marks.get(pane.name));
        pane.look(this.#given.looking.now);
      }
    });
    for (const [node, from] of old) {
      this.#glide(node, from);
    }
  }

  #glide(node: HTMLElement, from: DOMRect): void {
    const to = node.getBoundingClientRect();
    const isMoved = Math.abs(from.left - to.left) > 1 || Math.abs(from.width - to.width) > 1;
    if (!isMoved || !from.width || isStill(node)) {
      return;
    }
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
    node.animate([{ transform: start }, { transform: "none" }], {
      duration: Number.parseFloat(tokenOf(node, "settle")),
      easing: tokenOf(node, "press"),
    });
  }
}
