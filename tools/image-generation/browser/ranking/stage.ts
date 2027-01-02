import { make, say } from "@melodic-software/design-system";

import { settle } from "./animate-winner.ts";
import type { Answer } from "./answer.ts";
import { pictureAddress } from "./api-client.ts";
import { type Arrangement, arrange, cellOf, meanShape, type Room, type Space } from "./arrange.ts";
import { heart } from "./heart.ts";
import type { Opening } from "./messages.ts";
import { placeName, word } from "./strings.ts";

type Pictures = Opening["sets"][number]["pictures"];
interface Shown {
  readonly id: string;
  readonly node: HTMLElement;
  readonly frame: HTMLElement;
  readonly image: HTMLImageElement;
  readonly place: HTMLElement;
  readonly number: HTMLElement;
}
interface Layer {
  readonly element: HTMLElement;
  readonly pictures: readonly Shown[];
  readonly seen: Promise<unknown>;
}

const setsAhead = 3;
const setsBehind = 1;
const samenessOfShapes = 0.01;
const windowInUnits = { width: 16, height: 9 };
const gapInUnits = 0.2;
const numberInUnits = 0.68;
const smallestNumberInPixels = 44;

/** Everything grows with the window. */
export function spaceIn({ width, height }: Room): Space {
  const unit = Math.min(width / windowInUnits.width, height / windowInUnits.height);
  return {
    gap: Math.round(unit * gapInUnits),
    number: Math.round(Math.max(smallestNumberInPixels, unit * numberInUnits)),
  };
}
export const spaceNow = (): Space => spaceIn({ width: innerWidth, height: innerHeight });

/** Shows one set at a time. The next ones already lie painted under it, so a change needs no waiting. */
export function openStage(sets: readonly Pictures[], press: (number: number) => void) {
  const node = make("main", { class: "stage" });
  const layers = new Map<number, Layer>();
  let roomFor: (set: number) => Room = () => ({ width: innerWidth, height: innerHeight });
  let settling: { readonly set: number; readonly end: () => void } | undefined;
  let shown = 0;

  const arrangementIn = (set: number, room: Room): Arrangement =>
    arrange(
      (sets[set] ?? []).map(({ shape }) => shape),
      room,
      spaceNow(),
    );

  function fit(set: number, element: HTMLElement, room: Room): void {
    const space = spaceNow();
    const arrangement = arrangementIn(set, room);
    const { columns, number, width, height } = arrangement;
    const lengths = {
      "--gap": space.gap,
      "--number": space.number,
      "--width": width,
      "--height": height,
      "--room": room.height,
      "--row": columns * (cellOf(arrangement, space).width + space.gap),
    };
    for (const [name, pixels] of Object.entries(lengths)) {
      element.style.setProperty(name, `${pixels}px`);
    }
    element.dataset["number"] = number;
  }

  function drawPicture({ id, shape }: Pictures[number], index: number, all: Pictures): Shown {
    const usual = meanShape(all.map((one) => one.shape));
    const fills = Math.abs(shape / usual - 1) < samenessOfShapes;
    const image = make("img", {
      src: pictureAddress(id),
      alt: word("picture.unnamed", { number: index + 1 }),
      draggable: "false",
    });
    const place = make("span");
    const frame = make(
      "div",
      { class: "frame" },
      image,
      make("span", { class: "tag" }, place, heart()),
    );
    const number = make(
      "button",
      { type: "button", class: "button number" },
      make("span", {}, `${index + 1}`),
    );
    const wanted = heart();
    wanted.classList.add("wanted");
    const picture = make(
      "div",
      { class: `picture${fills ? " fills" : ""}`, onclick: () => press(index + 1) },
      frame,
      make("div", { class: "gutter" }, number, wanted),
    );
    return { id, node: picture, frame, image, place, number };
  }

  function layerOf(set: number): Layer {
    const known = layers.get(set);
    if (known) {
      return known;
    }
    const pictures = (sets[set] ?? []).map(drawPicture);
    const row = make("div", { class: "pictures" }, ...pictures.map((picture) => picture.node));
    const element = make("div", { class: "layer" }, row);
    const seen = Promise.all(pictures.map(({ image }) => image.decode().catch(() => undefined)));
    const layer = { element, pictures, seen };
    fit(set, element, roomFor(set));
    node.append(element);
    layers.set(set, layer);
    return layer;
  }

  function removeFarLayers(): void {
    for (const [set, { element }] of layers) {
      const isNear = set >= shown - setsBehind && set <= shown + setsAhead;
      if (!isNear && settling?.set !== set) {
        element.remove();
        layers.delete(set);
      }
    }
  }

  return {
    node,
    arrangementIn,
    show(set: number): Promise<unknown> {
      shown = set;
      if (settling?.set === set) {
        settling.end();
      }
      const layer = layerOf(set);
      const last = Math.min(sets.length - 1, set + setsAhead);
      for (let next = set + 1; next <= last; next += 1) {
        layerOf(next);
      }
      for (const [index, { element }] of layers) {
        element.style.setProperty("--level", index >= set ? `${sets.length - index}` : "0");
        element.inert = index !== set;
      }
      removeFarLayers();
      return layer.seen;
    },
    mark(set: number, { presses, ending }: Answer, isFavorite: boolean): void {
      const { element, pictures = [] } = layers.get(set) ?? {};
      element?.classList.toggle("choosing-favorite", isFavorite);
      for (const { id, node: picture, place, number } of pictures) {
        const index = presses.findIndex((one) => one.picture === id);
        const isRanked = index >= 0;
        picture.classList.toggle("ranked", isRanked);
        picture.classList.toggle("rejected", !isRanked && ending === "none-left");
        picture.classList.toggle("favorite", presses[index]?.favorite ?? false);
        picture.dataset["place"] = isRanked ? `${index + 1}` : "";
        number.setAttribute("aria-pressed", `${isRanked}`);
        say(place, isRanked ? placeName(index + 1) : "");
      }
    },
    async settle(set: number, target: Element): Promise<void> {
      settling?.end();
      const layer = layers.get(set);
      if (!layer) {
        return;
      }
      const { element, pictures } = layer;
      element.classList.add("settling");
      const winner = pictures.find((picture) => picture.node.dataset["place"] === "1");
      const others = pictures.filter((picture) => picture !== winner);
      const movements = settle(
        winner?.frame,
        others.map(({ frame }) => frame),
        target,
      );
      const own = {
        set,
        end(): void {
          settling = undefined;
          element.classList.remove("settling");
          for (const movement of movements) {
            movement.cancel();
          }
          removeFarLayers();
        },
      };
      settling = own;
      await Promise.allSettled(movements.map(({ finished }) => finished));
      if (settling === own) {
        own.end();
      }
    },
    fitAll(room: (set: number) => Room): void {
      roomFor = room;
      const rooms = [...layers].map(([set, { element }]) => ({ set, element, room: room(set) }));
      for (const { set, element, room: own } of rooms) {
        fit(set, element, own);
      }
    },
  };
}
