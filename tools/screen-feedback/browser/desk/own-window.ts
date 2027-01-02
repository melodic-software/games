import { type OwnIcon, watchSizes } from "@melodic-software/design-system";

import { corners, gap, isCorner, isSide, type Position, type Taken } from "../../core/docking.ts";
import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import type { Corners } from "../dock/corners.ts";
import { openDock } from "../dock/dock.ts";
import { positionKey } from "../dock/position-key.ts";
import { quietButton } from "../keys.ts";
import type { Pane } from "../panes/panes.ts";
import type { View } from "../slice.ts";
import { word } from "../strings.ts";
import { boxOf } from "../surface/box-of.ts";

const out: OwnIcon = {
  name: "own-window",
  lines: "M9.5 2.5h4v4M13.5 2.5l-6 6M6.5 3.5h-4v10h10v-4",
};
const back: OwnIcon = { name: "in-panel", lines: "M11 9H7V5M7 9l6.5-6.5M6.5 3.5h-4v10h10v-4" };

export interface Home {
  readonly root: ShadowRoot;
  readonly node: HTMLElement;
  readonly corners: Corners;
  paneOf(name: string): Pane;
  at(): Position;
}
const hintsOfPanel = ".desk[data-small] .told";
export const hintsIn = (root: ShadowRoot): readonly HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(hintsOfPanel),
];
export const windowsIn = (root: ShadowRoot): readonly HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(`.desk, .own-window, ${hintsOfPanel}`)].filter((one) =>
    one.checkVisibility(),
  );
export type KeepPlacement = (window: string, change: WindowPlacement) => void;
interface Given {
  readonly name: string;
  readonly node: HTMLElement;
  readonly handle: HTMLElement;
  readonly home: Home;
  readonly keepPlacement: KeepPlacement;
  readonly standAtMark?: () => void;
  readonly focus?: (opposite: HTMLElement) => void;
}

export function ownWindow({
  name,
  node,
  handle,
  home,
  keepPlacement,
  standAtMark,
  focus = (opposite) => opposite.focus(),
}: Given) {
  const { root } = home;
  const pane = home.paneOf(name);
  node.classList.add("headed");
  pane.putKeysAround(handle);
  const outside: readonly Position[] = [
    ...(standAtMark ? (["mark"] as const) : []),
    ...corners,
    "floating",
  ];
  const offers: readonly Position[] = ["panel", ...outside];
  const position = positionKey({
    at: () => dock.at(),
    goTo: (next) => dock.goTo(next),
    takenBy: (next) => dock.takenBy(next),
    titleOfWindow: pane.title,
    offers,
  });
  const leave = word("dock.detach", { title: pane.title });
  const pullOut = quietButton({ words: "", icon: out, name: leave, class: "out" }, () => {
    dock.goTo(outside.find((one) => dock.takenBy(one) === undefined) ?? "floating");
    focus(putBack);
  });
  const putBack = quietButton({ words: "", icon: back, name: word("dock.panel") }, () => {
    dock.goTo("panel");
    focus(pullOut);
  });
  const edgeOf = (at: Position): "left" | "right" | undefined =>
    (["left", "right"] as const).find((edge) => at.endsWith(edge));
  function takenByPanel(at: Position): Taken {
    if (!isCorner(at)) {
      return {};
    }
    const panelAt = home.at();
    const { offsetWidth, offsetHeight } = home.node;
    if (panelAt === "bottom") {
      return offsetHeight > innerHeight / 2 ? {} : { bottom: offsetHeight };
    }
    const edge = edgeOf(panelAt);
    if (edge === undefined || (isCorner(panelAt) && edge === edgeOf(at))) {
      return {};
    }
    return { [edge]: isSide(panelAt) ? offsetWidth : offsetWidth + gap };
  }
  const panelSize = watchSizes(() => dock.follow());

  function seat(isInside: boolean): void {
    const parent = isInside ? pane.node : root;
    pane.setHidden(!isInside);
    if (node.isConnected && node.parentNode !== parent) {
      const focused = root.activeElement;
      parent.append(node);
      if (focused instanceof HTMLElement && node.contains(focused)) {
        focused.focus({ preventScroll: true });
      }
    }
    for (const one of ["panel", "takes-hands", "own-window"]) {
      node.classList.toggle(one, !isInside);
    }
    pullOut.hidden = !isInside;
    putBack.hidden = isInside;
    position.key.hidden = isInside;
  }
  const dock = openDock({
    name,
    title: pane.title,
    node,
    handle,
    corners: home.corners,
    offers,
    start: "panel",
    panel: () => boxOf(home.node),
    taken: takenByPanel,
    ...(standAtMark && { standAtMark }),
    keep: (change) => keepPlacement(name, change),
    dressed({ position: at }) {
      seat(at === "panel");
      position.show(at);
    },
  });
  const isInPanel = (): boolean => dock.at() === "panel";
  return {
    pullOut,
    keys: [position.key, putBack],
    isInPanel,
    enter(): void {
      (isInPanel() ? pane.node : root).append(node);
      root.append(dock.signs);
      panelSize.observe(home.node);
      panelSize.observe(dock.signs);
    },
    show({ settings }: View): void {
      dock.show(settings.windows[name]);
    },
    stop(): void {
      panelSize.disconnect();
      dock.stop();
    },
  };
}
