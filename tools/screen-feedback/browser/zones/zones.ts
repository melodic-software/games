import { followDrag, make, type OwnIcon, say, unitOf } from "@melodic-software/design-system";

import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import { sharesAfterPull, type Way } from "../../core/zones.ts";
import { isAway } from "../controls.ts";
import { quietKey } from "../keys.ts";
import { word } from "../strings.ts";

const leastTexts = 8;
const step = 24;
const steps: Readonly<Partial<Record<string, number>>> = {
  ArrowLeft: -step,
  ArrowUp: -step,
  ArrowRight: step,
  ArrowDown: step,
};

const earlier: OwnIcon = { name: "zone-earlier", lines: "M8 13.2V3M3.8 7.2 8 3l4.2 4.2" };

export interface ZoneOffer {
  readonly name: string;
  readonly title: string;
  readonly share: number;
  readonly unfoldsWithContent?: boolean;
}
interface Around {
  readonly changed: () => void;
  readonly moveEarlier: () => void;
  readonly keep: (change: WindowPlacement) => void;
}
export type Zone = ReturnType<typeof openZone>;

function openZone(
  { name, title, share: shareAtFirst, unfoldsWithContent = false }: ZoneOffer,
  { changed, moveEarlier, keep }: Around,
) {
  let share = shareAtFirst;
  let isFolded = false;
  let given = "";
  let content: string | undefined = name;
  const fold = quietKey({ words: "", icon: "down", name: title, class: "fold zone-fold" }, () => {
    setFolded(!isFolded);
    if (!unfoldsWithContent) {
      keep({ isFolded });
    }
  });
  const move = quietKey(
    { words: "", icon: earlier, name: word("zones.earlier", { title }), class: "zone-earlier" },
    moveEarlier,
  );
  const heading = make("h2", { class: "zone-title" }, title);
  const node = make("div", { class: "zone" });

  function drawFold(): void {
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "zones.unfold" : "zones.fold", { title });
    fold.title = fold.ariaLabel;
    node.toggleAttribute("data-folded", isFolded);
  }
  function setFolded(folds: boolean): void {
    isFolded = folds;
    drawFold();
    changed();
  }
  function setShare(next: number): void {
    share = next;
    node.style.setProperty("--share", String(next));
  }
  setShare(share);
  drawFold();
  return {
    name,
    title,
    node,
    keys: [fold, move],
    heading,
    keep,
    setShare,
    share: (): number => share,
    isOpen: (): boolean => content !== undefined && !(node.hidden || isAway(node) || isFolded),
    count: (count: number): void => say(heading, word("zones.count", { title, count })),
    setFolded,
    showMove(isFirst: boolean, way: Way | undefined): void {
      const isFocused = move.matches(":focus");
      move.hidden = isFirst;
      move.ariaLabel = word(way === "across" ? "zones.earlierAcross" : "zones.earlier", { title });
      move.title = move.ariaLabel;
      if (isFocused && isFirst) {
        fold.focus();
      }
    },
    fill(next: string | undefined): void {
      if (next !== content) {
        content = next;
        node.toggleAttribute("data-empty", next === undefined);
        setFolded(false);
      }
    },
    show({ share: kept = shareAtFirst, isFolded: folds = false }: WindowPlacement): void {
      const next = JSON.stringify([kept, folds]);
      if (next === given) {
        return;
      }
      given = next;
      setShare(kept);
      if (!unfoldsWithContent && folds !== isFolded) {
        setFolded(folds);
      }
    },
  };
}

function openEdge(around: () => readonly [Zone, Zone] | undefined, way: () => Way | undefined) {
  let hand: { readonly from: number; readonly pull: (by: number) => void } | undefined;
  const sizeOf = ({ node }: Zone): number =>
    way() === "across" ? node.offsetWidth : node.offsetHeight;
  const placeOf = ({ clientX, clientY }: PointerEvent): number =>
    way() === "across" ? clientX : clientY;

  function pullFromHere(): (by: number) => void {
    const pair = around();
    if (!pair) {
      return () => undefined;
    }
    const [before, after] = pair;
    const from = {
      sizes: [sizeOf(before), sizeOf(after)],
      shares: [before.share(), after.share()],
      least: leastTexts * unitOf(node),
    } as const;
    return (by) => {
      const [first, second] = sharesAfterPull({ ...from, by });
      before.setShare(first);
      after.setShare(second);
      draw();
    };
  }
  function keep(): void {
    for (const zone of around() ?? []) {
      zone.keep({ share: zone.share() });
    }
  }
  const node = make("div", {
    class: "zone-edge",
    role: "separator",
    tabindex: 0,
    "aria-label": word("zones.edge"),
    title: word("zones.edge"),
    onkeydown(event: KeyboardEvent) {
      const by = steps[event.key];
      if (by !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        pullFromHere()(by);
        keep();
      }
    },
  });
  followDrag(node, {
    take(event) {
      hand = { from: placeOf(event), pull: pullFromHere() };
    },
    move(_, event) {
      hand?.pull(placeOf(event) - hand.from);
    },
    release() {
      hand = undefined;
      keep();
    },
  });
  function draw(): void {
    const pair = around();
    node.hidden = !pair;
    if (pair) {
      const [before, after] = [pair[0].share(), pair[1].share()];
      node.ariaOrientation = way() === "across" ? "vertical" : "horizontal";
      node.ariaValueNow = String(Math.round((100 * before) / (before + after)));
    }
  }
  return { node, draw };
}

interface Keeping {
  readonly keepPlacement: (window: string, change: WindowPlacement) => void;
  readonly keepOrder: (names: readonly [string, ...string[]]) => void;
}
export function openZones(offers: readonly ZoneOffer[], { keepPlacement, keepOrder }: Keeping) {
  let way: Way | undefined;
  let givenOrder = "";
  const usual = offers.map((offer): Zone => {
    const zone: Zone = openZone(offer, {
      changed: draw,
      moveEarlier: () => moveEarlier(zone),
      keep: (change) => keepPlacement(offer.name, change),
    });
    return zone;
  });
  let zones: readonly Zone[] = usual;
  const edges = usual.slice(1).map((_, at) =>
    openEdge(
      () => {
        const after = zones[at + 1];
        const before = zones.slice(0, at + 1).findLast((zone) => zone.isOpen());
        return before && after?.isOpen() ? [before, after] : undefined;
      },
      () => way,
    ),
  );
  const shownBefore = (zone: Zone): Zone | undefined =>
    zones.slice(0, zones.indexOf(zone)).findLast((one) => !one.node.hidden);
  function draw(): void {
    for (const edge of edges) {
      edge.draw();
    }
    for (const zone of zones) {
      zone.showMove(shownBefore(zone) === undefined, way);
    }
  }
  const node = make("div", { class: "zones" });
  function seat(): void {
    const { activeElement } = node.getRootNode() as Document | ShadowRoot;
    const all = zones.flatMap((zone, at) => [edges[at - 1]?.node ?? [], zone.node].flat());
    for (const [at, one] of all.entries()) {
      if (node.children[at] !== one) {
        node.insertBefore(one, node.children[at] ?? null);
      }
    }
    if (activeElement instanceof HTMLElement && node.contains(activeElement)) {
      activeElement.focus({ preventScroll: true });
    }
  }
  function moveEarlier(zone: Zone): void {
    const before = shownBefore(zone);
    const [first, ...others] = zones
      .filter((one) => one !== zone)
      .flatMap((one) => (one === before ? [zone, one] : [one]))
      .map(({ name }) => name);
    if (before && first !== undefined) {
      orderBy([first, ...others]);
      keepOrder([first, ...others]);
    }
  }
  function orderBy(names: readonly string[]): void {
    const placeOf = ({ name }: Zone): number =>
      names.includes(name) ? names.indexOf(name) : names.length;
    zones = usual.toSorted((one, other) => placeOf(one) - placeOf(other));
    seat();
    draw();
  }
  seat();
  return {
    node,
    zoneOf(name: string): Zone {
      const zone = zones.find((one) => one.name === name);
      if (!zone) {
        throw new RangeError(name);
      }
      return zone;
    },
    arrange(next: Way | undefined): void {
      way = next;
      draw();
    },
    show(
      placements: Readonly<Record<string, WindowPlacement>>,
      order: readonly string[] = [],
    ): void {
      if (order.join() !== givenOrder) {
        givenOrder = order.join();
        orderBy(order);
      }
      for (const zone of zones) {
        zone.show(placements[zone.name] ?? {});
      }
      draw();
    },
  };
}
