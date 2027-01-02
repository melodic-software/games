import { followDrag, make, type OwnIcon, say, unitOf } from "@melodic-software/design-system";

import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import { sizesAfterPull, type Way } from "../../core/panes.ts";
import { isAway } from "../controls.ts";
import { quietButton } from "../keys.ts";
import { word } from "../strings.ts";

const leastTexts = 8;
const step = 24;
const steps: Readonly<Partial<Record<string, number>>> = {
  ArrowLeft: -step,
  ArrowUp: -step,
  ArrowRight: step,
  ArrowDown: step,
};

const earlier: OwnIcon = { name: "pane-earlier", lines: "M8 13.2V3M3.8 7.2 8 3l4.2 4.2" };

export interface PaneOffer {
  readonly name: string;
  readonly title: string;
  readonly size: number;
  readonly expandsWithContent?: boolean;
}
interface Around {
  readonly changed: () => void;
  readonly moveEarlier: () => void;
  readonly keep: (change: WindowPlacement) => void;
}
export type Pane = ReturnType<typeof openPane>;

function openPane(
  { name, title, size: sizeAtFirst, expandsWithContent = false }: PaneOffer,
  { changed, moveEarlier, keep }: Around,
) {
  let size = sizeAtFirst;
  let isCollapsed = false;
  let given = "";
  let content: string | undefined = name;
  const collapse = quietButton(
    { words: "", icon: "down", name: title, class: "collapse pane-collapse" },
    () => {
      setCollapsed(!isCollapsed);
      if (!expandsWithContent) {
        keep({ isCollapsed });
      }
    },
  );
  const move = quietButton(
    { words: "", icon: earlier, name: word("panes.earlier", { title }), class: "pane-earlier" },
    moveEarlier,
  );
  const heading = make("h2", { class: "pane-title" }, title);
  const node = make("div", { class: "pane" });

  function drawCollapse(): void {
    collapse.ariaExpanded = String(!isCollapsed);
    collapse.ariaLabel = word(isCollapsed ? "panes.expand" : "panes.collapse", { title });
    collapse.title = collapse.ariaLabel;
    node.toggleAttribute("data-collapsed", isCollapsed);
  }
  function setCollapsed(next: boolean): void {
    isCollapsed = next;
    drawCollapse();
    changed();
  }
  function setSize(next: number): void {
    size = next;
    node.style.setProperty("--size", String(next));
  }
  setSize(size);
  drawCollapse();
  return {
    name,
    title,
    node,
    heading,
    putKeysAround(title: HTMLElement): void {
      title.before(collapse);
      title.after(move);
    },
    keep,
    setSize,
    size: (): number => size,
    isOpen: (): boolean => content !== undefined && !(node.hidden || isAway(node) || isCollapsed),
    count: (count: number): void => say(heading, word("panes.count", { title, count })),
    setCollapsed,
    setHidden(isHidden: boolean): void {
      if (isHidden !== node.hidden) {
        node.hidden = isHidden;
        changed();
      }
    },
    showMove(isFirst: boolean, way: Way | undefined): void {
      const isFocused = move.matches(":focus");
      move.hidden = isFirst;
      move.ariaLabel = word(way === "across" ? "panes.earlierAcross" : "panes.earlier", { title });
      move.title = move.ariaLabel;
      if (isFocused && isFirst) {
        collapse.focus();
      }
    },
    fill(next: string | undefined): void {
      if (next !== content) {
        content = next;
        node.toggleAttribute("data-empty", next === undefined);
        setCollapsed(false);
      }
    },
    show({ size: kept = sizeAtFirst, isCollapsed: next = false }: WindowPlacement): void {
      const shown = JSON.stringify([kept, next]);
      if (shown === given) {
        return;
      }
      given = shown;
      setSize(kept);
      if (!expandsWithContent && next !== isCollapsed) {
        setCollapsed(next);
      }
    },
  };
}

function openEdge(around: () => readonly [Pane, Pane] | undefined, way: () => Way | undefined) {
  let hand: { readonly from: number; readonly pull: (by: number) => void } | undefined;
  const pixelsOf = ({ node }: Pane): number =>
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
      pixels: [pixelsOf(before), pixelsOf(after)],
      sizes: [before.size(), after.size()],
      least: leastTexts * unitOf(node),
    } as const;
    return (by) => {
      const [first, second] = sizesAfterPull({ ...from, by });
      before.setSize(first);
      after.setSize(second);
      draw();
    };
  }
  function keep(): void {
    for (const pane of around() ?? []) {
      pane.keep({ size: pane.size() });
    }
  }
  const node = make("div", {
    class: "pane-edge",
    role: "separator",
    tabindex: 0,
    "aria-label": word("panes.edge"),
    title: word("panes.edge"),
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
      const [before, after] = [pair[0].size(), pair[1].size()];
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
export function openPanes(offers: readonly PaneOffer[], { keepPlacement, keepOrder }: Keeping) {
  let way: Way | undefined;
  let givenOrder = "";
  const usual = offers.map((offer): Pane => {
    const pane: Pane = openPane(offer, {
      changed: draw,
      moveEarlier: () => moveEarlier(pane),
      keep: (change) => keepPlacement(offer.name, change),
    });
    return pane;
  });
  let panes: readonly Pane[] = usual;
  const edges = usual.slice(1).map((_, at) =>
    openEdge(
      () => {
        const after = panes[at + 1];
        const before = panes.slice(0, at + 1).findLast((pane) => pane.isOpen());
        return before && after?.isOpen() ? [before, after] : undefined;
      },
      () => way,
    ),
  );
  const shownBefore = (pane: Pane): Pane | undefined =>
    panes.slice(0, panes.indexOf(pane)).findLast((one) => !one.node.hidden);
  function draw(): void {
    for (const edge of edges) {
      edge.draw();
    }
    for (const pane of panes) {
      pane.showMove(shownBefore(pane) === undefined, way);
    }
  }
  const node = make("div", { class: "panes" });
  function seat(): void {
    const { activeElement } = node.getRootNode() as Document | ShadowRoot;
    const all = panes.flatMap((pane, at) => [edges[at - 1]?.node ?? [], pane.node].flat());
    for (const [at, one] of all.entries()) {
      if (node.children[at] !== one) {
        node.insertBefore(one, node.children[at] ?? null);
      }
    }
    if (activeElement instanceof HTMLElement && node.contains(activeElement)) {
      activeElement.focus({ preventScroll: true });
    }
  }
  function moveEarlier(pane: Pane): void {
    const before = shownBefore(pane);
    const [first, ...others] = panes
      .filter((one) => one !== pane)
      .flatMap((one) => (one === before ? [pane, one] : [one]))
      .map(({ name }) => name);
    if (before && first !== undefined) {
      orderBy([first, ...others]);
      keepOrder([first, ...others]);
    }
  }
  function orderBy(names: readonly string[]): void {
    const placeOf = ({ name }: Pane): number =>
      names.includes(name) ? names.indexOf(name) : names.length;
    panes = usual.toSorted((one, other) => placeOf(one) - placeOf(other));
    seat();
    draw();
  }
  seat();
  return {
    node,
    paneOf(name: string): Pane {
      const pane = panes.find((one) => one.name === name);
      if (!pane) {
        throw new RangeError(name);
      }
      return pane;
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
      for (const pane of panes) {
        pane.show(placements[pane.name] ?? {});
      }
      draw();
    },
  };
}
