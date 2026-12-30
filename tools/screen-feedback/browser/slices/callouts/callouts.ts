import {
  keepInside,
  make,
  placeBeside,
  quietKey,
  say,
  windowBox,
} from "@melodic-software/design-system";

import { claimOf, letterOf, readCallout } from "#core/callout.ts";
import type { Box, MovedMark, Places } from "#core/contracts.ts";
import type { Callout } from "#core/generated/feedback-log.ts";
import { type CalloutPlace, isTouching, placeCallouts } from "#core/place-callouts.ts";
import { pathOf } from "#core/shapes.ts";

import type { CalloutsOnPage } from "../../own-things.ts";
import { word } from "../../strings.ts";
import { type Line, line } from "../../surface/line.ts";
import { contentInWindow } from "../../surface/things.ts";

interface Given {
  readonly host: HTMLElement;
  readonly panel: HTMLElement;
  readonly comment: (callout: Callout, card: Box) => void;
  readonly goTo: (target: string) => void;
  readonly moved: () => void;
}
interface Shown {
  readonly callout: Callout;
  readonly target: string;
  readonly card: HTMLElement;
  readonly badge: HTMLElement;
  readonly line: Line;
}
interface Opened {
  readonly id: string;
  readonly right?: number;
  readonly down?: number;
}

const gap = 8;
const fromEdge = 12;

const boxOf = (element: Element): Box => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};
const sidesOf = ({ x, y, width, height }: Box) => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
});
const isInWindow = (box: Box): boolean =>
  box.width > 0 && isTouching(box, { x: 0, y: 0, width: innerWidth, height: innerHeight });

function drawEvidence({ evidence }: ReturnType<typeof readCallout>): HTMLDetailsElement[] {
  return evidence.map(({ label, words, links }) =>
    make(
      "details",
      { class: "evidence" },
      make("summary", {}, label),
      words ? make("p", { class: "lines" }, words) : undefined,
      links.length === 0
        ? undefined
        : make(
            "ul",
            {},
            ...links.map(({ name, address }) =>
              make(
                "li",
                {},
                make("a", { href: address, target: "_blank", rel: "noreferrer" }, name),
              ),
            ),
          ),
    ),
  );
}

/**
 * What the agent explains: a card beside each thing, with a line to it, and a badge where a card would
 * hide something. What is out of view is counted.
 */
export function openCallouts({ host, panel, comment, goTo, moved }: Given) {
  const more = quietKey({ words: "", icon: "spot", class: "callouts-more panel takes-hands" }, () =>
    showNext(),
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
  let layout = "";
  let away: readonly Shown[] = [];
  const small = new Set<string>();
  const places = new Map<string, Places[string]>();
  const boxes = new Map<string, Box>();
  const newSize = new ResizeObserver(() => place());

  function draw(callout: Callout, index: number): Shown {
    const { id } = callout;
    const letter = letterOf(index);
    const said = readCallout(callout);
    const isNote = said.verdict === undefined;
    const kind = isNote ? " is-note" : "";
    const name = word(isNote ? "callout.note" : "callout.name", { letter });
    const evidence = drawEvidence(said);
    const card = make(
      "section",
      { class: "callout panel takes-hands", role: "note", "aria-label": name },
      make(
        "header",
        { class: "callout-head" },
        make("b", { class: `callout-letter${kind}` }, letter),
        make(
          "div",
          { class: "callout-said" },
          isNote ? make("small", {}, word("callout.isNote")) : undefined,
          make("p", { class: "lines" }, said.words),
          isNote ? undefined : make("p", { class: "lines verdict" }, said.verdict),
        ),
        quietKey({ words: "", icon: "comment", name: word("callout.comment", { letter }) }, () =>
          comment(callout, boxOf(card)),
        ),
        quietKey({ words: "", icon: "close", name: word("callout.close", { letter }) }, () =>
          close(id),
        ),
      ),
      ...evidence,
    );
    for (const part of evidence) {
      // Why: the card grows, and would lose its place to a badge just when the person reads it.
      part.addEventListener("toggle", () => part.open && opened?.id !== id && keepOpen(id));
    }
    const badge = make(
      "button",
      {
        type: "button",
        class: `callout-badge${kind}`,
        title: name,
        "aria-label": `${name}: ${claimOf(callout)}`,
      },
      letter,
    );
    badge.addEventListener("click", () => toggle(id));
    return { callout, target: callout.target[0].id, card, badge, line: line("callout-line") };
  }
  const shownWith = (id: string): Shown | undefined =>
    shown.find(({ callout }) => callout.id === id);
  const boxOfTarget = ({ target }: Shown): Box | undefined =>
    places.get(target) === "shown" ? boxes.get(target) : undefined;

  function open(id: string): void {
    small.delete(id);
    opened = { id };
    place();
  }
  function keepOpen(id: string): void {
    const one = shownWith(id);
    const target = one && boxOfTarget(one);
    const card = one && boxOf(one.card);
    opened = { id, ...(target && card && { right: card.x - target.x, down: card.y - target.y }) };
    place();
  }
  function close(id: string): void {
    small.add(id);
    opened = opened?.id === id ? undefined : opened;
    place();
    shownWith(id)?.badge.focus();
  }
  function toggle(id: string): void {
    if (opened?.id === id) {
      close(id);
    } else {
      open(id);
      shownWith(id)?.card.querySelector("button")?.focus();
    }
  }
  function showNext(): void {
    const at = away.findIndex(({ callout }) => callout.id === opened?.id);
    const next = away[(at + 1) % away.length];
    if (next) {
      open(next.callout.id);
      goTo(next.target);
    }
  }

  function putOpened(one: Shown, target: Box, taken: readonly Box[]): Box {
    const { card } = one;
    const { right, down } = opened ?? {};
    if (right !== undefined && down !== undefined) {
      const most = Math.max(gap, innerWidth - card.offsetWidth - gap);
      card.style.left = `${Math.round(Math.min(Math.max(gap, target.x + right), most))}px`;
      card.style.top = `${Math.round(target.y + down)}px`;
      keepInside(card, { room: windowBox(), gap });
    }
    if (right === undefined || taken.some((panelBox) => isTouching(panelBox, boxOf(card)))) {
      const things = [sidesOf(target), ...taken.map(sidesOf)] as const;
      placeBeside(card, { things, room: windowBox(), gap });
      const { x, y } = boxOf(card);
      opened = { id: one.callout.id, right: x - target.x, down: y - target.y };
    }
    return boxOf(card);
  }
  function put({ card, badge, line: toThing }: Shown, at: CalloutPlace, isOpened: boolean): void {
    const isCard = at.is === "card";
    if (isCard) {
      card.style.left = `${Math.round(at.box.x)}px`;
      card.style.top = `${Math.round(at.box.y)}px`;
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
  function putCount(used: readonly Box[], panels: readonly Box[]): void {
    more.hidden = away.length === 0;
    if (more.hidden) {
      return;
    }
    say(count, word("callout.away", { count: away.length }));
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
    ].map(([x = 0, y = 0]) => ({ x, y, width, height }));
    const freeOf = (all: readonly Box[]): Box | undefined =>
      spots.find((spot) => !all.some((one) => isTouching(one, spot)));
    const spot = freeOf(used) ?? freeOf(panels) ?? spots[0];
    more.style.left = `${spot?.x}px`;
    more.style.top = `${spot?.y}px`;
  }

  function place(): void {
    if (shown.length === 0) {
      more.hidden = true;
      return;
    }
    const panels = [boxOf(panel)].filter(isInWindow);
    const reading = opened && shownWith(opened.id);
    const target = reading && boxOfTarget(reading);
    const open = reading && target && putOpened(reading, target, panels);
    const taken = [...panels, ...(open ? [open] : [])];
    const content = contentInWindow(host);
    const now = placeCallouts({
      window: { width: innerWidth, height: innerHeight },
      callouts: shown.map((one) => ({
        id: one.callout.id,
        target: boxOfTarget(one),
        card:
          one === reading || small.has(one.callout.id)
            ? undefined
            : { width: one.card.offsetWidth, height: one.card.offsetHeight },
      })),
      taken,
      content,
    });
    const next = JSON.stringify([open, [...now]]);
    away = shown.filter(({ callout }) => now.get(callout.id)?.is === "away");
    for (const one of shown) {
      const isOpened = one === reading && open !== undefined;
      put(one, now.get(one.callout.id) ?? { is: "away" }, isOpened);
    }
    const standing = [...now.values()].flatMap((at) => (at.is === "card" ? [at.box] : []));
    putCount([...taken, ...standing, ...content], panels);
    if (next !== layout) {
      layout = next;
      moved();
    }
  }

  const callouts: CalloutsOnPage = {
    calloutAt: (element) =>
      shown.find(({ card, badge }) => card.contains(element) || badge === element)?.callout,
    nodeOf(id) {
      const one = shownWith(id);
      return (
        one && (one.badge.hidden || one.card.hasAttribute("data-shown") ? one.card : one.badge)
      );
    },
    under: (areas) =>
      shown
        .filter(({ card, badge }) =>
          [card, badge].some(
            (one) =>
              one.checkVisibility({ visibilityProperty: true }) &&
              areas.some((area) => isTouching(area, boxOf(one))),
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
    ...callouts,
    node,
    show(all: readonly Callout[]): void {
      const next = JSON.stringify(all.map(({ id }) => id));
      if (next === given) {
        return;
      }
      const isFirst = given === "";
      given = next;
      newSize.disconnect();
      shown = all.map(draw);
      cards.replaceChildren(
        ...shown.map(({ line: toThing }) => toThing.node),
        ...shown.flatMap(({ card, badge }) => [card, badge]),
      );
      if (shown.length > 0) {
        newSize.observe(panel);
        for (const { card } of shown) {
          newSize.observe(card);
        }
        addEventListener("resize", place);
      } else {
        removeEventListener("resize", place);
      }
      if (!isFirst && shown.length > 0) {
        say(news, word("callout.news", { count: shown.length }));
      }
      place();
    },
    moved(all: readonly MovedMark[]): void {
      const own = all.filter(({ target }) => shown.some((one) => one.target === target));
      for (const { target, box } of own) {
        boxes.set(target, box);
      }
      if (own.length > 0) {
        place();
      }
    },
    heard(told: Places): void {
      const own = Object.entries(told).filter(([id]) => shown.some(({ target }) => target === id));
      for (const [id, state] of own) {
        places.set(id, state);
      }
      if (own.length > 0) {
        place();
      }
    },
    stop(): void {
      newSize.disconnect();
      removeEventListener("resize", place);
    },
  };
}
