import {
  keepInside,
  type MenuRow,
  make,
  placeBeside,
  say,
  watchSizes,
  windowBox,
} from "@melodic-software/design-system";

import { claimOf, letterOf, readCallout, sourcesIn } from "#core/callout.ts";
import type { MovedMark, PlaceState, Places } from "#core/contracts.ts";
import type { Callout } from "#core/generated/feedback-log.ts";
import { answerTo as answerOf } from "#core/own-targets.ts";
import { type Box, isTouching, pathOf, sidesOf } from "#core/shapes.ts";

import { calloutsHere } from "../../callouts-here.ts";
import { contextMenuOf } from "../../context-menu-of.ts";
import { quietButton } from "../../keys.ts";
import type {
  Answering,
  AroundCallouts,
  CalloutSlice,
  CalloutsOnPage,
  ContextAction,
  View,
} from "../../slice.ts";
import { word } from "../../strings.ts";
import { boxOf } from "../../surface/box-of.ts";
import { urlHere } from "../../surface/describe.ts";
import { type Line, line } from "../../surface/line.ts";
import { contentInWindow } from "./content-in-window.ts";
import {
  badgeSize,
  type CalloutPlace,
  type Content,
  isAround,
  isClearlyOver,
  moveCallouts,
  placeCallouts,
} from "./place-callouts.ts";

interface Shown {
  readonly callout: Callout;
  readonly letter: string;
  readonly target: string;
  readonly card: HTMLElement;
  readonly trouble: HTMLElement;
  readonly badge: HTMLElement;
  readonly line: Line;
}
interface Taken {
  readonly used: readonly Box[];
  readonly panels: readonly Box[];
}
interface Opened {
  readonly id: string;
  readonly right?: number;
  readonly down?: number;
  readonly isOnThing?: boolean;
  readonly isPut?: boolean;
  readonly search?: "going" | "failed";
}

const styles = new URL("./callouts.css", import.meta.url).href;
const gap = 8;
const fromEdge = 12;
const restMilliseconds = 100;
const changeMilliseconds = 250;
const longestWaitWhileSomethingMoves = 1000;
const restPerPlacing = 9;
const troubles: Readonly<Record<Exclude<PlaceState, "shown">, () => string>> = {
  gone: () => word("place.gone"),
  unsure: () => word("place.unsure"),
  hidden: () => word("place.hidden"),
};

const isSeen = (element: Element): boolean => element.checkVisibility({ visibilityProperty: true });
const sizeNow = () => ({ width: innerWidth, height: innerHeight });
const boxesOf = (at: CalloutPlace): Box[] => {
  if (at.is === "away") {
    return [];
  }
  return [at.is === "card" ? at.box : { ...at.at, width: badgeSize, height: badgeSize }];
};
const corner = (): Box => ({ x: 0, y: innerHeight, width: 0, height: 0 });
const isAtMark = (one: Node): boolean =>
  one instanceof HTMLElement && one.dataset.position === "mark";
const isInWindow = (box: Box): boolean =>
  box.width > 0 && isTouching(box, { x: 0, y: 0, width: innerWidth, height: innerHeight });

const drawLink = ({ name, url }: ReturnType<typeof readCallout>["references"][number]) =>
  make("a", { href: url, target: "_blank", rel: "noreferrer" }, name);
function drawFinding({ finding, evidence }: ReturnType<typeof readCallout>): HTMLElement[] {
  const count = sourcesIn(evidence.flatMap(({ links }) => links));
  const isBare = evidence.length === 0;
  const basis = isBare ? word("callout.noEvidence") : word("callout.sources", { count });
  return [
    make("p", { class: "lines finding" }, finding),
    ...(isBare || count > 0 ? [make("p", { class: "basis" }, basis)] : []),
  ];
}
function drawEvidence({ evidence }: ReturnType<typeof readCallout>): HTMLDetailsElement[] {
  return evidence.map(({ label, text: words, links }) =>
    make(
      "details",
      { class: "evidence" },
      make("summary", { title: word("callout.evidenceHelp") }, label),
      words ? make("p", { class: "lines" }, words) : undefined,
      links.length === 0
        ? undefined
        : make("ul", {}, ...links.map((link) => make("li", {}, drawLink(link)))),
    ),
  );
}

const nodeOf = ({ badge, card }: Shown): HTMLElement =>
  badge.hidden || card.hasAttribute("data-shown") ? card : badge;

function openCallouts(around: AroundCallouts) {
  const { screen, host, panel, windows, comment, goTo, moved } = around;
  screen.wear(styles);
  const more = quietButton(
    {
      words: "",
      icon: "spot",
      class: "callouts-more panel takes-hands",
      help: word("callout.moreHelp"),
    },
    () => showNext(),
  );
  more.hidden = true;
  const count = make("span", {});
  more.append(count);
  const news = make("p", { class: "unseen", role: "status" });
  const cards = make("div", { class: "callouts" });
  const node = make("div", {}, cards, more, news);
  let shown: readonly Shown[] = [];
  let given = "";
  let opened: Opened | undefined;
  let order: readonly string[] = [];
  let layout = "";
  let away: readonly Shown[] = [];
  let content: readonly Content[] = [];
  let numbers: readonly Box[] = [];
  let atRest: {
    readonly now: ReadonlyMap<string, CalloutPlace>;
    readonly targets: ReadonlyMap<string, Box>;
  } = { now: new Map(), targets: new Map() };
  let rest: ReturnType<typeof setTimeout> | undefined;
  let movingSince: number | undefined;
  let pause = 0;
  let mayPlaceAt = 0;
  let telling: ReturnType<typeof setTimeout> | undefined;
  const small = new Set<string>();
  const places = new Map<string, Places[string]>();
  const boxes = new Map<string, Box>();
  node.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && closeLast()) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  const follow = (changed: readonly Node[]): void =>
    changed.every(isAtMark) ? putCount() : place();
  const newSize = watchSizes(follow);
  const newPlace = new MutationObserver((changes) => {
    const isMoved = changes.some(({ attributeName }) => attributeName === "data-position");
    follow(isMoved ? [panel] : changes.map(({ target }) => target));
  });
  const watched = new Set<HTMLElement>();
  let besideCount: Taken = { used: [], panels: [] };

  function draw(callout: Callout, index: number): Shown {
    const { id } = callout;
    const letter = letterOf(index);
    const said = readCallout(callout);
    const isNote = said.finding === undefined;
    const kind = isNote ? " is-note" : "";
    const name = word(isNote ? "callout.note" : "callout.name", { letter });
    const evidence = drawEvidence(said);
    const trouble = make("p", { class: "callout-trouble" });
    trouble.hidden = true;
    const card = make(
      "section",
      {
        class: "callout panel takes-hands",
        role: "note",
        "aria-label": name,
        ...contextMenuOf("callout", id),
      },
      make(
        "header",
        { class: "callout-head" },
        make("b", { class: `badge callout-letter${kind}` }, letter),
        make(
          "div",
          { class: "callout-said" },
          isNote ? make("small", {}, word("callout.isNote")) : undefined,
          make("p", { class: "lines" }, said.text),
          ...(isNote ? [] : drawFinding(said)),
          said.references.length === 0
            ? undefined
            : make(
                "p",
                { class: "see-also" },
                word("callout.seeAlso"),
                ...said.references.flatMap((link) => [" ", drawLink(link)]),
              ),
          trouble,
        ),
        quietButton({ words: "", icon: "comment", name: word("callout.comment", { letter }) }, () =>
          comment(answerTo(callout)),
        ),
        quietButton({ words: "", icon: "close", name: word("callout.close", { letter }) }, () =>
          close(id),
        ),
      ),
      ...evidence,
    );
    for (const part of evidence) {
      part.addEventListener("toggle", () => part.open && opened?.id !== id && keepOpen(id));
    }
    const badge = make(
      "button",
      {
        type: "button",
        class: `badge callout-badge${kind}`,
        title: name,
        "aria-label": `${name}: ${claimOf(callout)}`,
        ...contextMenuOf("callout", id),
      },
      make("span", {}, letter),
    );
    badge.addEventListener("click", () => toggle(id));
    const target = callout.target[0].id;
    return { callout, letter, target, card, trouble, badge, line: line("callout-line") };
  }
  const shownWith = (id: string): Shown | undefined =>
    shown.find(({ callout }) => callout.id === id);
  const boxOfTarget = ({ target }: Shown): Box | undefined =>
    places.get(target) === "shown" ? boxes.get(target) : undefined;

  function answerTo(callout: Callout): Required<Answering> {
    const one = shownWith(callout.id);
    const isThingThere = one !== undefined && (places.get(one.target) ?? "gone") !== "gone";
    const box = one && (boxOfTarget(one) ?? boxOf(nodeOf(one)));
    return {
      target: answerOf(callout, { page: urlHere(), isThingThere }),
      where: { box: box ?? corner() },
    };
  }
  function keepFocusNear(one: Shown | undefined): void {
    const keysOf = ({ card, badge }: Shown): (HTMLElement | null)[] => [
      card.querySelector("button"),
      badge,
    ];
    const ofPanel = panel.querySelectorAll("button");
    const next = [...(one ? keysOf(one) : []), more, ...shown.flatMap(keysOf), ...ofPanel];
    next.find((key) => key && isSeen(key))?.focus();
  }
  function focusedNow(): Element | undefined {
    const { activeElement } = node.getRootNode() as ShadowRoot;
    return activeElement && node.contains(activeElement) ? activeElement : undefined;
  }

  function rememberOpened(id: string): void {
    order = [...order.filter((one) => one !== id), id];
  }
  function closeLast(): boolean {
    const focused = focusedNow() ?? null;
    const last = shown
      .filter(({ card }) => isSeen(card))
      .toSorted(
        (one, other) =>
          order.indexOf(one.callout.id) - order.indexOf(other.callout.id) ||
          Number(one.card.contains(focused)) - Number(other.card.contains(focused)),
      )
      .at(-1);
    if (last) {
      close(last.callout.id);
    }
    return last !== undefined;
  }
  function open(id: string): void {
    rememberOpened(id);
    small.delete(id);
    opened = { id, search: "going" };
    place();
    restSoon();
  }
  function keepOpen(id: string): void {
    const one = shownWith(id);
    const target = one && boxOfTarget(one);
    const card = one && boxOf(one.card);
    rememberOpened(id);
    opened = { id, ...(target && card && { right: card.x - target.x, down: card.y - target.y }) };
    place();
  }
  function close(id: string): void {
    small.add(id);
    opened = opened?.id === id ? undefined : opened;
    place();
  }
  function toggle(id: string): void {
    if (opened?.id === id) {
      close(id);
    } else {
      open(id);
      keepFocusNear(shownWith(id));
    }
  }
  function showNext(): void {
    const at = shown.findIndex(({ callout }) => callout.id === opened?.id) + 1;
    const next = [...shown.slice(at), ...shown.slice(0, at)].find((one) => away.includes(one));
    if (next) {
      open(next.callout.id);
      goTo(next.target);
    }
  }

  function freePlace(card: HTMLElement, target: Box, taken: readonly Box[]): Box | undefined {
    card.style.maxHeight = `${innerHeight - 2 * gap}px`;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const callouts = [{ id: "", target, card: size }];
    const place = placeCallouts({ window: sizeNow(), callouts, taken, content }).get("");
    return place?.is === "card" ? place.box : undefined;
  }
  function putAt(card: HTMLElement, { x, y }: Pick<Box, "x" | "y">): void {
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  }
  function placeFreely(
    card: HTMLElement,
    beside: Box,
    { panels, badges = [] }: { readonly panels: readonly Box[]; readonly badges?: readonly Box[] },
  ): void {
    const free = freePlace(card, beside, [...panels, ...badges]);
    if (free) {
      putAt(card, free);
      return;
    }
    const room = windowBox();
    const things = [sidesOf(beside), ...[...panels, ...badges, ...numbers].map(sidesOf)] as const;
    placeBeside(card, { things, room, gap });
    const under = panels.find((panelBox) => isTouching(panelBox, boxOf(card)));
    if (under) {
      placeBeside(card, { things, room: { ...room, bottom: under.y }, gap });
    }
  }
  function putBesideThing(
    { callout, card, badge }: Shown,
    target: Box,
    panels: readonly Box[],
  ): void {
    const badges = badge.hidden ? [] : [boxOf(badge)];
    const { right, down } = opened ?? {};
    if (right !== undefined && down !== undefined) {
      const most = Math.max(gap, innerWidth - card.offsetWidth - gap);
      card.style.maxHeight = `${innerHeight - 2 * gap}px`;
      putAt(card, { x: Math.min(Math.max(gap, target.x + right), most), y: target.y + down });
      keepInside(card, { room: windowBox(), gap });
    }
    const isOver = (all: readonly Box[]): boolean =>
      all.some((one) => isTouching(one, boxOf(card)));
    if (
      right === undefined ||
      isOver(panels) ||
      (isOver([target]) && !opened?.isOnThing) ||
      (isOver(content) && freePlace(card, target, [...panels, ...badges]))
    ) {
      placeFreely(card, target, { panels, badges });
      const { x, y } = boxOf(card);
      const isOnThing = isOver([target]);
      opened = { id: callout.id, right: x - target.x, down: y - target.y, isOnThing };
    }
  }
  function putWithoutThing(card: HTMLElement, panels: readonly Box[]): void {
    const now = boxOf(card);
    const beside = more.hidden ? corner() : boxOf(more);
    const isOver = (all: readonly Box[]): boolean => all.some((one) => isTouching(one, now));
    if (
      !(opened?.isPut && isAround({ x: 0, y: 0, ...sizeNow() }, now)) ||
      isOver(panels) ||
      (isOver(content) && freePlace(card, beside, panels))
    ) {
      placeFreely(card, beside, { panels });
      opened &&= { ...opened, isPut: true };
    }
  }
  function troubleOf(one: Shown): string | undefined {
    const state = places.get(one.target) ?? "gone";
    const isOnlyAway = state === "hidden" && opened?.search !== "failed";
    return state === "shown" || isOnlyAway ? undefined : troubles[state]();
  }
  function putOpened(one: Shown, panels: readonly Box[]): Box | undefined {
    const { card, trouble } = one;
    const target = boxOfTarget(one);
    const said = troubleOf(one);
    trouble.hidden = said === undefined;
    if (target) {
      putBesideThing(one, target, panels);
    } else if (said === undefined) {
      return undefined;
    } else {
      trouble.textContent = said;
      putWithoutThing(card, panels);
    }
    return boxOf(card);
  }
  function putOne(
    { card, badge, line: toThing }: Shown,
    at: CalloutPlace,
    isOpened: boolean,
  ): void {
    const isCard = at.is === "card";
    if (isCard) {
      putAt(card, at.box);
    }
    card.toggleAttribute("data-shown", isCard || isOpened);
    toThing.draw(isCard ? pathOf(at.line) : "");
    badge.hidden = at.is !== "badge";
    badge.ariaExpanded = String(isOpened);
    if (at.is === "badge") {
      badge.style.left = `${Math.round(at.at.x)}px`;
      badge.style.top = `${Math.round(at.at.y)}px`;
    }
  }
  function nameOfAway(): string {
    const lost = away.filter(({ target }) =>
      ["gone", "unsure"].includes(places.get(target) ?? ""),
    ).length;
    const outOfView = away.length - lost;
    if (lost > 0 && outOfView > 0) {
      return word("callout.awayAndLost", { count: outOfView, lost });
    }
    return lost > 0
      ? word("callout.lost", { count: lost })
      : word("callout.away", { count: outOfView });
  }
  function putCount(): void {
    const { panels } = besideCount;
    const used = [...besideCount.used, ...windows().filter(isAtMark).map(boxOf)];
    more.hidden = away.length === 0;
    if (more.hidden) {
      return;
    }
    say(count, nameOfAway());
    const { width, height } = boxOf(more);
    const right = innerWidth - width - fromEdge;
    const bottom = innerHeight - height - fromEdge;
    const abovePanel = (panels[0]?.y ?? innerHeight) - height - gap;
    const spots = [
      [fromEdge, bottom],
      [fromEdge, abovePanel],
      [right, abovePanel],
      [fromEdge, fromEdge],
      [right, fromEdge],
    ]
      .map(([x = 0, y = 0]) => ({ x, y, width, height }))
      .filter(({ x, y }) => x >= 0 && y >= 0);
    const steps = (from: number, to: number, step: number): number[] =>
      Array.from(
        { length: Math.max(0, Math.ceil((to - from) / step)) },
        (_, at) => from + at * step,
      );
    const anywhere = steps(fromEdge, bottom, height + gap).flatMap((y) =>
      steps(fromEdge, right, badgeSize).map((x) => ({ x, y, width, height })),
    );
    const isFree = (spot: Box, all: readonly Box[]): boolean =>
      !all.some((one) => isTouching(one, spot));
    const spot =
      spots.find((one) => isFree(one, [...used, ...content])) ??
      [...spots, ...anywhere].find((one) => isFree(one, used));
    more.hidden = !spot;
    if (spot) {
      putAt(more, spot);
    }
  }

  function targetsNow(): ReadonlyMap<string, Box> {
    const pairs = shown.flatMap((one) => {
      const box = boxOfTarget(one);
      return box ? [[one.callout.id, box] as const] : [];
    });
    return new Map(pairs);
  }
  function placeAnew(taken: readonly Box[], reading: Shown | undefined): void {
    const targets = targetsNow();
    const isBadge = (one: Shown): boolean => one === reading || small.has(one.callout.id);
    const callouts = shown.map((one) => ({
      id: one.callout.id,
      target: targets.get(one.callout.id),
      card: isBadge(one)
        ? undefined
        : { width: one.card.offsetWidth, height: one.card.offsetHeight },
    }));
    atRest = { targets, now: placeCallouts({ window: sizeNow(), callouts, taken, content }) };
  }
  function placesNow(taken: readonly Box[]): ReadonlyMap<string, CalloutPlace> {
    const { now, targets } = atRest;
    return moveCallouts(now, { window: sizeNow(), taken, was: targets, now: targetsNow() });
  }
  function put(isAtRest: boolean): void {
    if (shown.length === 0) {
      more.hidden = true;
      return;
    }
    const focused = focusedNow();
    const fixed = windows().filter((one) => !isAtMark(one));
    putAround(fixed.map(boxOf).filter(isInWindow), isAtRest);
    if (focused && !isSeen(focused)) {
      const last = shown.find(({ card, badge }) => badge === focused || card.contains(focused));
      keepFocusNear(last ?? (opened && shownWith(opened.id)));
    }
  }
  function putAround(panels: readonly Box[], isAtRest: boolean): void {
    if (isAtRest) {
      content = [...contentInWindow(host), ...numbers];
    }
    const reading = opened && shownWith(opened.id);
    const open = reading && putOpened(reading, panels);
    const taken = [...panels, ...(open ? [open] : [])];
    if (isAtRest) {
      placeAnew(taken, reading);
    }
    const now = isAtRest ? atRest.now : placesNow(taken);
    putAll(now, open && reading);
    besideCount = { used: [...taken, ...[...now.values()].flatMap(boxesOf)], panels };
    putCount();
    const next = JSON.stringify([open, [...now]]);
    if (next !== layout) {
      layout = next;
      moved();
    }
  }
  function putAll(now: ReadonlyMap<string, CalloutPlace>, read: Shown | undefined): void {
    for (const one of shown) {
      putOne(one, now.get(one.callout.id) ?? { is: "away" }, one === read);
    }
    away = shown.filter((one) => one !== read && now.get(one.callout.id)?.is === "away");
  }
  function place(): void {
    clearTimeout(rest);
    rest = undefined;
    movingSince = undefined;
    const began = performance.now();
    put(true);
    const now = performance.now();
    pause = restPerPlacing * (now - began);
    mayPlaceAt = now + pause;
  }
  function settle(): void {
    opened = opened?.search === "going" ? { ...opened, search: "failed" } : opened;
    place();
  }
  function restSoon(): void {
    const now = performance.now();
    movingSince ??= now;
    clearTimeout(rest);
    rest = setTimeout(
      settle,
      Math.min(
        restMilliseconds,
        movingSince + Math.max(longestWaitWhileSomethingMoves, pause) - now,
      ),
    );
  }
  function placeSoon(): void {
    if (shown.length > 0) {
      const wait = Math.max(changeMilliseconds, mayPlaceAt - performance.now());
      rest ??= setTimeout(settle, wait);
    }
  }
  function moveAlong(): void {
    put(false);
    restSoon();
  }

  function stopWatching(): void {
    newSize.disconnect();
    newPlace.disconnect();
    watched.clear();
  }
  function watchWindows(): void {
    for (const one of shown.length > 0 ? windows() : []) {
      if (!watched.has(one)) {
        watched.add(one);
        newSize.observe(one);
        newPlace.observe(one, { attributeFilter: ["style", "data-position"] });
      }
    }
  }
  function announce(words: string): void {
    clearTimeout(telling);
    say(news, "");
    telling = setTimeout(() => say(news, words), restMilliseconds);
  }

  const nameOfShown = ({ card }: Shown): string => card.ariaLabel ?? "";
  const actionOn = (rowOn: (one: Shown, view: View) => MenuRow | undefined): ContextAction => ({
    place: "context-menu",
    about: ["callout"],
    section: "open",
    nameOf({ id }) {
      const one = shownWith(id);
      return one && nameOfShown(one);
    },
    rowsOn({ id }, view) {
      const one = shownWith(id);
      const row = one && rowOn(one, view);
      return row ? [row] : [];
    },
  });
  const contextActions = [
    actionOn(({ callout: { id }, card }) =>
      isSeen(card)
        ? { words: word("panel.collapse"), choose: () => close(id) }
        : { words: word("menu.open"), choose: () => open(id) },
    ),
    actionOn(({ callout, letter }) => ({
      words: word("callout.comment", { letter }),
      choose: () => comment(answerTo(callout)),
    })),
    actionOn(({ target }, { connection }) =>
      places.get(target) === "hidden" && connection === "connected"
        ? { words: word("thread.showPlace"), choose: () => goTo(target) }
        : undefined,
    ),
  ];

  const onPage: CalloutsOnPage = {
    calloutAt: (element) =>
      shown.find(({ card, badge }) => card.contains(element) || badge === element)?.callout,
    nodeOf(id) {
      const one = shownWith(id);
      return one && nodeOf(one);
    },
    boxes: () => shown.map(nodeOf).filter(isSeen).map(boxOf),
    answerTo,
    under: (areas) =>
      shown
        .filter(({ card, badge }) =>
          [card, badge].some(
            (one) => isSeen(one) && areas.some((area) => isClearlyOver(area, boxOf(one))),
          ),
        )
        .map(({ callout }) => callout.id),
    open(id) {
      open(id);
      const one = shownWith(id);
      if (one && !boxOfTarget(one)) {
        goTo(one.target);
      }
    },
  };
  return {
    ...onPage,
    node,
    contextActions,
    show(view: View, isNews: boolean): void {
      node.toggleAttribute("data-not-shown", !view.settings.now.marks);
      const all = calloutsHere(view);
      const next = JSON.stringify(all.map(({ id }) => id));
      if (next === given) {
        watchWindows();
        return;
      }
      given = next;
      stopWatching();
      const hadFocus = focusedNow() !== undefined;
      shown = all.map(draw);
      cards.replaceChildren(
        ...shown.map(({ line: toThing }) => toThing.node),
        ...shown.flatMap(({ card, badge }) => [card, badge]),
      );
      if (shown.length > 0) {
        watchWindows();
        for (const { card } of shown) {
          newSize.observe(card);
        }
        addEventListener("resize", place);
      } else {
        removeEventListener("resize", place);
      }
      if (isNews && shown.length > 0) {
        announce(word("callout.news", { count: shown.length }));
      }
      place();
      if (hadFocus) {
        keepFocusNear(shown[0]);
      }
    },
    moved(all: readonly MovedMark[]): void {
      const own = all.filter(({ target }) => shown.some((one) => one.target === target));
      for (const { target, box } of own) {
        boxes.set(target, box);
      }
      if (own.length > 0) {
        moveAlong();
      }
    },
    changed: placeSoon,
    numbered(next: readonly Box[]): void {
      numbers = next;
      placeSoon();
    },
    heard(told: Places): void {
      const own = Object.entries(told).filter(([id]) => shown.some(({ target }) => target === id));
      const isNews = own.some(([id]) => !places.has(id));
      for (const [id, state] of own) {
        places.set(id, state);
      }
      if (isNews) {
        place();
      } else if (own.length > 0) {
        moveAlong();
      }
    },
    stop(): void {
      clearTimeout(rest);
      clearTimeout(telling);
      stopWatching();
      removeEventListener("resize", place);
    },
  };
}

export const callouts: CalloutSlice = {
  settings: ["controls.callouts"],
  openCallouts,
  marksOf: (view, frames) =>
    calloutsHere(view, frames).map(({ target: [target] }) => ({
      target: { ...target, source: urlHere() },
      status: "followed",
      isFollowed: true,
      isOnlyFollowed: true,
      hasUnread: false,
      isBeingWritten: false,
      isHidden: false,
    })),
};
