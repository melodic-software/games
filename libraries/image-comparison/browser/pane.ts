import { button, clamp, type IconName, icon, make, say } from "@melodic-software/design-system";

import type { Place } from "./arrange.ts";
import { word } from "./strings.ts";
import type { Framed, Layer, Lens, Look, Spot } from "./view-modes/lens.ts";
import { placeFramed, plainLens } from "./view-modes/lenses.ts";

export interface ComparedPicture {
  /** What it is called on the table, such as A. */
  readonly name: string;
  readonly address: string;
  readonly width: number;
  readonly height: number;
  /** The same picture in other sizes, in pixels across. The one that fits how large it is seen is shown. */
  readonly copies?: readonly { readonly address: string; readonly width: number }[];
}
/** What is written on a picture beside its name. */
export interface Mark {
  readonly icon: IconName;
  readonly words: string;
  /** Takes the color of that name from the look. */
  readonly tone: "best" | "usable" | "no";
}

const exactFromZoom = 1.6;
const center = 0.5;
const middle: Spot = { x: center, y: center };
const softShareOfWidth = 0.018;
const restMilliseconds = 160;

function isFromAnotherSite(address: string): boolean {
  const { origin, protocol } = new URL(address, document.baseURI);
  return protocol.startsWith("http") && origin !== location.origin;
}

/** One picture on the table: a window with the picture behind it, and its name in the corner. */
export class Pane {
  readonly name: string;
  readonly node: HTMLElement;
  readonly #address: string;
  readonly #image: HTMLImageElement;
  readonly #cross = make("span", { class: "pane-cross", hidden: true });
  readonly #mark = make("span", { class: "pane-mark" });
  readonly #noLens = make("p", { class: "notice pane-no-lens", role: "status", hidden: true });
  readonly #trouble: HTMLElement;
  readonly #layers = new Map<Lens, Promise<Layer | undefined>>();
  #lens: Lens = plainLens;
  #layer: Layer | undefined;
  #place: Place = { left: 0, top: 0, width: 1, height: 1 };
  #look: Look = { ...middle, zoom: 1 };
  #resting: ReturnType<typeof setTimeout> | undefined;
  /** The spot that must be in the middle when everyone looks at the same thing. */
  matched: Spot | undefined;

  constructor({ name, address, copies = [] }: ComparedPicture) {
    this.name = name;
    this.#address = address;
    this.#image = make("img", {
      alt: word("pictures.one", { name }),
      draggable: "false",
      srcset: copies.map((copy) => `${copy.address} ${copy.width}w`).join(", ") || undefined,
    });
    this.#trouble = make(
      "div",
      { class: "pane-trouble", hidden: true },
      make("p", {}, word("pictures.notLoaded")),
      button({ words: word("pictures.again"), icon: "reset" }, () => this.#load(), "small"),
    );
    this.node = make(
      "figure",
      { class: "pane" },
      this.#image,
      this.#cross,
      make("figcaption", {}, make("b", { class: "badge" }, name), this.#mark),
      this.#noLens,
      this.#trouble,
    );
    this.#image.addEventListener("load", () => {
      delete this.node.dataset["loading"];
      void this.wear(this.#lens);
    });
    this.#image.addEventListener("error", () => {
      if (this.#image.crossOrigin !== null) {
        this.#ask(null);
        return;
      }
      delete this.node.dataset["loading"];
      this.#trouble.hidden = false;
    });
    this.#load();
  }

  isOf({ name, address }: ComparedPicture): boolean {
    return name === this.name && address === this.#address;
  }

  #load(): void {
    this.#trouble.hidden = true;
    this.node.dataset["loading"] = word("pictures.loading");
    this.#ask(isFromAnotherSite(this.#address) ? "anonymous" : null);
  }

  #ask(crossOrigin: "anonymous" | null): void {
    this.#image.crossOrigin = crossOrigin;
    this.#image.src = this.#address;
  }

  put(place: Place): void {
    this.#place = place;
    for (const side of ["left", "top", "width", "height"] as const) {
      this.node.style[side] = `${place[side]}px`;
    }
    this.node.style.setProperty("--soft", `${place.width * softShareOfWidth}px`);
  }

  say(isChosen: boolean, mark: Mark | undefined): void {
    this.node.classList.toggle("chosen", isChosen);
    if (this.#mark.dataset["words"] !== (mark?.words ?? "")) {
      this.#mark.dataset["words"] = mark?.words ?? "";
      this.#mark.dataset["tone"] = mark?.tone ?? "";
      this.#mark.replaceChildren(...(mark ? [icon(mark.icon), make("span", {}, mark.words)] : []));
    }
  }

  async wear(lens: Lens): Promise<void> {
    this.#lens = lens;
    this.node.dataset["lens"] = lens.id;
    const layer = await this.#layerOf(lens);
    if (this.#lens === lens) {
      this.#show(layer);
      this.#noLens.hidden = !lens.layer || layer !== undefined;
      say(this.#noLens, word("pictures.noLens", { lens: lens.words }));
    }
  }

  /** Undefined when the lens needs none, and when this picture cannot be shown that way. */
  async #layerOf(lens: Lens): Promise<Layer | undefined> {
    try {
      const layer = this.#layers.get(lens) ?? Promise.resolve(lens.layer?.(this.#image));
      this.#layers.set(lens, layer);
      return await layer;
    } catch {
      this.#layers.delete(lens);
      return undefined;
    }
  }

  #show(layer: Layer | undefined): void {
    if (layer !== this.#layer) {
      this.#layer?.node.remove();
      this.#layer = layer;
      this.#image.classList.toggle("behind", layer !== undefined);
      if (layer) {
        this.#image.after(layer.node);
      }
    }
    this.look(this.#look);
  }

  look(look: Look): void {
    this.#look = look;
    const framed = this.#framed();
    if (this.#layer) {
      this.#layer.draw(framed);
      return;
    }
    this.#fetchCopyFor(framed.wide);
    placeFramed(this.#image, framed);
  }

  #fetchCopyFor(wide: number): void {
    const image = this.#image;
    const sizes = `${Math.ceil(wide)}px`;
    clearTimeout(this.#resting);
    if (image.srcset && image.sizes !== sizes && this.node.isConnected) {
      const askFor = (): void => {
        image.sizes = sizes;
      };
      if (image.sizes) {
        this.#resting = setTimeout(askFor, restMilliseconds);
      } else {
        askFor();
      }
    }
  }

  /** How far the picture moves, from 0 to 1, when the hand moves this far. */
  shareOf(right: number, down: number): Spot {
    const { wide, high } = this.#framed();
    return { x: right / wide, y: down / high };
  }

  /** How far this picture is shifted, so that the matched spot comes to the middle. */
  get #shift(): Spot {
    const share = clamp((this.#look.zoom - 1) / (exactFromZoom - 1), 0, 1);
    const { x, y } = this.matched ?? middle;
    return { x: (x - center) * share, y: (y - center) * share };
  }

  /** Where this picture is looked at in fact: the shared look, kept within its edges. */
  get lookNow(): Look {
    const { left, top, wide, high, width, height } = this.#framed();
    const { x, y } = this.#shift;
    return { ...this.#look, x: (width / 2 - left) / wide - x, y: (height / 2 - top) / high - y };
  }

  #framed(): Framed {
    const { width, height, picture = this.#place } = this.#place;
    const { x, y, zoom } = this.#look;
    const [wide, high] = [picture.width * zoom, picture.height * zoom];
    const isAnywhere = this.matched !== undefined || this.#look.isOverscrolled;
    const keep = (spot: number, share: number): number => {
      if (isAnywhere) {
        return spot;
      }
      return share >= center ? center : clamp(spot, share, 1 - share);
    };
    const { x: right, y: down } = this.#shift;
    const across = keep(x + right, width / wide / 2);
    const along = keep(y + down, height / high / 2);
    return {
      width,
      height,
      wide,
      high,
      left: width / 2 - across * wide,
      top: height / 2 - along * high,
      look: this.#look,
    };
  }

  /** The spot of this picture under a point of the window, from 0 to 1. */
  spotAt(x: number, y: number): Spot {
    const box = this.node.getBoundingClientRect();
    const { left, top, wide, high } = this.#framed();
    return { x: (x - box.left - left) / wide, y: (y - box.top - top) / high };
  }

  /** The same, as the shared look counts it, so that it means the same thing in every picture. */
  sharedSpotAt(x: number, y: number): Spot {
    const spot = this.spotAt(x, y);
    const { x: right, y: down } = this.#shift;
    return { x: spot.x - right, y: spot.y - down };
  }

  /** The other way of spotAt: where a spot of this picture is. Undefined if it is not seen. */
  placeOf({ x, y }: Spot): Spot | undefined {
    const box = this.node.getBoundingClientRect();
    const { left, top, wide, high, width, height } = this.#framed();
    const [right, down] = [left + x * wide, top + y * high];
    const isSeen = right >= 0 && right <= width && down >= 0 && down <= height;
    return isSeen ? { x: box.left + right, y: box.top + down } : undefined;
  }

  /** Shows the spot that is under the mouse in another picture. */
  cross(shared: Spot | undefined): void {
    this.#cross.hidden = !shared || this.#layer !== undefined;
    if (shared) {
      const { left, top, wide, high } = this.#framed();
      const { x, y } = this.#shift;
      const [right, down] = [left + (shared.x + x) * wide, top + (shared.y + y) * high];
      this.#cross.style.transform = `translate(${right}px, ${down}px)`;
    }
  }
}
