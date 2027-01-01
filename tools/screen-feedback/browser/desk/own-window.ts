import type { OwnIcon } from "@melodic-software/design-system";

import { corners, type Position } from "../../core/docking.ts";
import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import { openDock } from "../dock/dock.ts";
import { positionKey } from "../dock/position-key.ts";
import { quietKey } from "../keys.ts";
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
  paneOf(name: string): Pane;
  at(): Position;
}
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
  handle.before(...pane.keys);
  const offers = (): readonly Position[] => [
    "panel",
    ...(standAtMark ? (["mark"] as const) : []),
    ...corners.filter((corner) => corner !== home.at()),
    "floating",
  ];
  const position = positionKey({ at: () => dock.at(), goTo: (next) => dock.goTo(next), offers });
  const leave = word("dock.detach", { title: pane.title });
  const pullOut = quietKey({ words: "", icon: out, name: leave, class: "out" }, () => {
    dock.goTo(offers()[1] ?? "floating");
    focus(putBack);
  });
  const putBack = quietKey({ words: "", icon: back, name: word("dock.panel") }, () => {
    dock.goTo("panel");
    focus(pullOut);
  });
  let homeWasAt = home.at();
  const edgeOf = (at: Position): string | undefined =>
    ["left", "right"].find((edge) => at.endsWith(edge));
  function leaveRoomForPanel(): void {
    const edge = edgeOf(home.at());
    const isBeside = edge !== undefined && edge !== edgeOf(dock.at());
    node.style.setProperty("--panel-beside", `${isBeside ? home.node.offsetWidth : 0}px`);
  }
  const panelSize = new ResizeObserver(leaveRoomForPanel);

  function seat(isInside: boolean): void {
    const parent = isInside ? pane.node : root;
    pane.node.hidden = !isInside;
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
    node,
    handle,
    offers,
    start: "panel",
    panel: () => boxOf(home.node),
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
    },
    show({ settings }: View): void {
      dock.show(settings.windows[name]);
      if (home.at() !== homeWasAt) {
        homeWasAt = home.at();
        dock.dress();
      }
      leaveRoomForPanel();
    },
    stop(): void {
      panelSize.disconnect();
      dock.stop();
    },
  };
}
