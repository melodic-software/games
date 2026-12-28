import { cap, make, say } from "@melodic-software/design-system";

import { pictureAddress } from "./api-client.ts";
import { heart } from "./heart.ts";
import type { Take } from "./keyboard-shortcuts.ts";
import type { Reveal, RevealedPicture, RevealedSet, Score } from "./messages.ts";
import { nameOf, placeName, word } from "./strings.ts";
import { type Liking, likingOf, likings, verdictOn } from "./summary.ts";

interface Part {
  readonly place: number | "alone";
  readonly count: number;
}

const wholeInPercent = 100;

const partName = (place: Part["place"]): string =>
  place === "alone" ? word("result.alone") : placeName(place);

function partsOf({ places, alone, refused }: Score): Part[] {
  const parts: Part[] = [
    ...places.map((count, index) => ({ place: index + 1, count })),
    { place: "alone", count: alone },
    { place: 0, count: refused },
  ];
  return parts.filter(({ count }) => count > 0);
}

function drawPart({ place, count }: Part): HTMLElement {
  const title = word("result.part", { place: partName(place), count });
  const part = make("span", { "data-place": place, title }, `${count}`);
  part.style.flexGrow = `${count}`;
  return part;
}

function drawMaker(score: Score, most: number): HTMLElement {
  const { maker, favorites, shown } = score;
  const parts = make("span", { class: "parts" }, ...partsOf(score).map(drawPart));
  parts.style.width = `${(shown / most) * wholeInPercent}%`;
  return make(
    "div",
    { class: "maker" },
    make("span", { class: "name" }, nameOf(maker)),
    make("span", {}, parts),
    make(
      "span",
      {
        class: `favorites${favorites === 0 ? " none" : ""}`,
        title: word("result.favorites"),
      },
      heart(),
      make("b", {}, `${favorites}`),
    ),
  );
}

function drawBarKey(makers: readonly Score[]): HTMLElement[] {
  const places = Math.max(0, ...makers.map((score) => score.places.length));
  const drawn = new Set(makers.flatMap(partsOf).map(({ place }) => place));
  const inOrder = [
    ...Array.from({ length: places }, (_none, index) => index + 1),
    "alone",
    0,
  ] as const;
  return inOrder
    .filter((place) => drawn.has(place))
    .map((place) => make("li", { "data-place": place }, partName(place)));
}

function drawPicture(
  { id, maker, place, favorite }: RevealedPicture,
  _index: number,
  { length }: readonly RevealedPicture[],
): HTMLElement {
  const hasPlace = length > 1 || place === 0;
  const looks = [...(place === 0 ? ["refused"] : []), ...(favorite ? ["favorite"] : [])];
  const src = pictureAddress(id);
  const image = make("img", { src, alt: word("picture.by", { maker: nameOf(maker) }) });
  return make(
    "figure",
    { class: looks.join(" "), "data-place": place },
    make("a", { href: src, target: "_blank" }, image),
    make(
      "figcaption",
      {},
      hasPlace ? make("span", { class: "place-name" }, placeName(place)) : undefined,
      heart(),
      make("span", {}, nameOf(maker)),
    ),
  );
}

function drawSet({ name, pictures }: RevealedSet): HTMLElement {
  const revealed = make("div", { class: "revealed" }, ...pictures.map(drawPicture));
  revealed.style.setProperty("--others", `${Math.max(1, pictures.length - 1)}`);
  revealed.style.setProperty("--all", `${pictures.length}`);
  return make("section", {}, make("h3", {}, nameOf(name)), revealed);
}

function drawGroup(liking: Liking, sets: readonly RevealedSet[], take: Take): HTMLElement {
  const count = make("span", { class: "how-many" }, `${sets.length}`);
  const askAgain = { words: word("result.askAgain"), shortcut: "S" };
  const content =
    liking === "skipped"
      ? [
          make("p", {}, sets.map(({ name }) => nameOf(name)).join(", ")),
          cap(askAgain, () => take({ does: "ask-skipped-again" })),
        ]
      : [make("div", { class: "sets" }, ...sets.map(drawSet))];
  return make(
    "section",
    { "data-liking": liking },
    make("h2", {}, word(`group.${liking}`), count),
    ...content,
  );
}

function drawHead({ sets, makers }: Reveal): HTMLElement {
  const { headline, proof, rest } = verdictOn(sets);
  const most = Math.max(...makers.map(({ shown }) => shown));
  return make(
    "header",
    { class: "result-head" },
    make(
      "div",
      {},
      make("h1", {}, headline),
      make("p", { class: "proof" }, proof),
      make("p", {}, rest),
      make("p", {}, word("result.limits")),
    ),
    make(
      "section",
      {},
      ...makers.map((maker) => drawMaker(maker, most)),
      make("ul", { class: "bar-key" }, ...drawBarKey(makers)),
    ),
  );
}

export function openResult(take: Take) {
  const node = make("article", { class: "result", tabindex: "-1" });
  return {
    node,
    show(reveal: Reveal): void {
      const groups = likings
        .map((liking) => ({ liking, own: reveal.sets.filter((set) => likingOf(set) === liking) }))
        .filter(({ own }) => own.length > 0)
        .map(({ liking, own }) => drawGroup(liking, own, take));
      const note = make("p", { class: "order-note" });
      say(note, word("result.order"));
      node.replaceChildren(drawHead(reveal), ...groups, note);
      node.scrollTop = 0;
      requestAnimationFrame(() => node.focus({ preventScroll: true }));
    },
  };
}
