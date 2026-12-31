import type { OwnIcon } from "@melodic-software/design-system";

import { corners, type Place } from "../../core/docking.ts";
import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { CalloutsOnPage, Desk, View } from "../slice.ts";
import { word } from "../strings.ts";
import { openEditor } from "./editor.ts";
import type { openPanel } from "./panel.ts";

const name = "conversation";
const out: OwnIcon = {
  name: "own-window",
  lines: "M9.5 2.5h4v4M13.5 2.5l-6 6M6.5 3.5h-4v10h10v-4",
};
const back: OwnIcon = { name: "in-panel", lines: "M11 9H7V5M7 9l6.5-6.5M6.5 3.5h-4v10h10v-4" };

interface Around {
  readonly root: ShadowRoot;
  readonly panel: ReturnType<typeof openPanel>;
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
  readonly keepPlacement: (window: string, change: WindowPlacement) => void;
}

export function openConversation(
  desk: Desk<"useTool" | "withdraw">,
  { root, panel, nodeOfCallout, keepPlacement }: Around,
) {
  const offers = (): readonly Place[] => [
    "panel",
    "mark",
    ...corners.filter((corner) => corner !== panel.at()),
    "loose",
  ];
  const placing = placeKey({ at: () => dock.at(), goTo: (next) => dock.goTo(next), offers });
  const pullOut = quietKey({ words: "", icon: out, name: word("dock.own"), class: "out" }, () =>
    dock.goTo("mark"),
  );
  const putBack = quietKey({ words: "", icon: back, name: word("dock.panel") }, () =>
    dock.goTo("panel"),
  );
  const editor = openEditor(desk, {
    panel: panel.node,
    nodeOfCallout,
    windowKeys: [placing.key, pullOut, putBack],
  });
  const { node } = editor;
  let panelWasAt = panel.at();

  function seat(isInside: boolean): void {
    const home = isInside ? panel.seat : root;
    if (node.isConnected && node.parentNode !== home) {
      const focused = root.activeElement;
      home.append(node);
      if (focused instanceof HTMLElement && node.contains(focused)) {
        focused.focus({ preventScroll: true });
      }
    }
    for (const one of ["panel", "takes-hands"]) {
      node.classList.toggle(one, !isInside);
    }
    pullOut.hidden = !isInside;
    putBack.hidden = isInside;
    placing.key.hidden = isInside;
  }
  const dock = openDock({
    node,
    handle: editor.handle,
    offers,
    start: "panel",
    panel: () => {
      const { x, y, width, height } = panel.node.getBoundingClientRect();
      return { x, y, width, height };
    },
    standAtMark: editor.place,
    keep: (change) => keepPlacement(name, change),
    dressed({ place }) {
      seat(place === "panel");
      placing.show(place);
    },
  });
  const isInPanel = (): boolean => dock.at() === "panel";
  return {
    ...editor,
    isInPanel,
    enter(): void {
      (isInPanel() ? panel.seat : root).append(node);
      root.append(dock.signs);
    },
    show(view: View): void {
      dock.show(view.settings.windows[name]);
      if (panel.at() !== panelWasAt) {
        panelWasAt = panel.at();
        dock.dress();
      }
      editor.show(view);
    },
    stop(): void {
      editor.stop();
      dock.stop();
    },
  };
}
