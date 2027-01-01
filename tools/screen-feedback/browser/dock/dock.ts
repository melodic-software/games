import { followDrag, make, say, unitOf } from "@melodic-software/design-system";

import {
  beginsDrag,
  comeLoose,
  corners,
  dockAt,
  type Edge,
  type Form,
  isBound,
  keptInside,
  landing,
  type Place,
  pulled,
  sides,
  sizeToKeep,
  towardsMiddle,
} from "../../core/docking.ts";
import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import type { Box, Point } from "../../core/shapes.ts";
import { word } from "../strings.ts";

const narrow = "(width < 480px)";
const sheetEdge: Edge = { across: 0, down: -1 };
const edges: readonly Edge[] = ([-1, 0, 1] as const).flatMap((across) =>
  ([-1, 0, 1] as const).flatMap((down) => (across === 0 && down === 0 ? [] : [{ across, down }])),
);
const steps: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const nearStep = 12;
const farStep = 48;
const foldsBelow = 0.8;
const leastSheet = 13.5;

const boxOf = (node: Element): Box => {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
};
const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
const between = (from: Point, to: Point): Point => ({ x: to.x - from.x, y: to.y - from.y });

type DockedPlace = Exclude<Place, "loose">;
interface Dressed {
  readonly place: Place;
  readonly isFolded: boolean;
  readonly isAtFoot: boolean;
}
interface Dockable {
  readonly node: HTMLElement;
  readonly handle: HTMLElement;
  readonly offers: () => readonly Place[];
  readonly start: DockedPlace;
  readonly panel?: () => Box;
  readonly standAtMark?: () => void;
  readonly keep: (change: WindowPlacement) => void;
  readonly dressed: (now: Dressed) => void;
}
interface Hold {
  readonly pointer: number;
  readonly hand: Point;
  readonly box: Box;
  readonly from: Place;
  hasBegun: boolean;
  isGivenUp: boolean;
}

export function openDock({
  node,
  handle,
  offers,
  start: startAtFirst,
  panel,
  standAtMark,
  keep,
  dressed,
}: Dockable) {
  const narrowWindow = matchMedia(narrow);
  const isNarrowAtStart = narrowWindow.matches;
  const isSheet = (): boolean => !panel && narrowWindow.matches;
  const preview = make("div", { class: "docked landing", hidden: true });
  const goals = [...corners, ...sides].map((place) =>
    make("i", { class: "dock-goal", "data-goal": place }),
  );
  const says = make("output", { class: "dock-says" });
  const signs = make("div", { class: "docking-signs" }, ...goals, preview, says);
  let start = startAtFirst;
  let kept: WindowPlacement = {};
  let passing: WindowPlacement = {};
  let given = "";
  let hold: Hold | undefined;
  let isFoldedForNow: boolean | undefined;
  let isAside = false;
  let wasAside = false;

  const now = (): WindowPlacement => ({ ...kept, ...passing });
  function placeNow(): Place {
    const { place = start } = now();
    if (panel && narrowWindow.matches) {
      return "panel";
    }
    return offers().includes(place) ? place : start;
  }
  const isFolded = (): boolean =>
    !panel && (isFoldedForNow ?? (isAside || (now().isFolded ?? isNarrowAtStart)));
  function unfoldForNow(isWanted: boolean): void {
    if (isWanted ? isFolded() : isFoldedForNow === false) {
      isFoldedForNow = isWanted ? false : undefined;
      dress();
    }
  }
  function foldForNow(): void {
    isFoldedForNow = true;
    dress();
  }
  function stepAside(isWanted: boolean): void {
    if (isWanted !== wasAside) {
      wasAside = isWanted;
      isAside = isWanted;
      dress();
    }
  }
  const formNow = (): Form => (isSheet() ? "sheet" : placeNow());
  const roomNow = (): Box => boxOf(signs);

  function wear(one: HTMLElement, { place = start, ...sizes }: WindowPlacement): void {
    one.dataset.place = place;
    const { x, y, width, height, sideWidth, bottomHeight, sheetHeight } = sizes;
    const lines = {
      "--x": x === undefined ? undefined : `${x}px`,
      "--y": y === undefined ? undefined : `${y}px`,
      "--width": width,
      "--height": height || undefined,
      "--side-width": sideWidth,
      "--bottom-height": bottomHeight,
      "--sheet-height": sheetHeight,
    };
    for (const [name, value] of Object.entries(lines)) {
      one.style.setProperty(name, value === undefined ? null : String(value));
    }
  }
  function dress(): void {
    const place = placeNow();
    node.classList.toggle("docked", place !== "panel");
    if (place === "panel") {
      node.removeAttribute("tabindex");
    } else {
      node.tabIndex = 0;
    }
    wear(node, { ...now(), place });
    node.toggleAttribute("data-folded", isFolded());
    const isAtFoot = isSheet() || place.startsWith("bottom");
    dressed({ place, isFolded: isFolded(), isAtFoot });
    node.style.setProperty("--own-height", `${node.offsetHeight}px`);
    if (place === "mark") {
      standAtMark?.();
    } else {
      for (const name of ["left", "top", "max-height"]) {
        node.style.removeProperty(name);
      }
    }
  }
  function put(change: WindowPlacement): void {
    kept = { ...kept, ...change };
    isFoldedForNow = change.isFolded === undefined ? isFoldedForNow : undefined;
    isAside &&= change.isFolded === undefined;
    passing = {};
    dress();
    keep(change);
  }
  function goTo(place: Place): void {
    if (place !== "loose") {
      put(dockAt(place));
      return;
    }
    const { x, y } = now();
    const at =
      x === undefined || y === undefined ? towardsMiddle(boxOf(node), roomNow()) : { x, y };
    put(comeLoose(placeNow(), keptInside(at, boxOf(node), roomNow())));
  }
  function hint(goal: Place | undefined): void {
    signs.toggleAttribute("data-on", goal !== undefined);
    preview.hidden = goal === undefined || goal === "loose" || goal === "panel";
    node.toggleAttribute("data-held", goal !== undefined);
    if (goal === undefined) {
      return;
    }
    for (const one of goals) {
      one.hidden = !offers().some((place) => place === one.dataset.goal);
    }
    say(says, word(`dock.${goal}`));
    wear(says, now());
    wear(preview, { ...now(), place: goal });
    preview.style.setProperty("--own-height", `${node.offsetHeight}px`);
  }

  const goalNow = (hand: Point): Place =>
    landing({ hand, box: boxOf(node), room: roomNow(), places: offers(), panel: panel?.() });
  function moveTo(held: Hold, hand: Point): void {
    const by = between(held.hand, hand);
    held.hasBegun ||= beginsDrag(held.from, by);
    if (!held.hasBegun) {
      return;
    }
    const share = (held.hand.x - held.box.x) / held.box.width;
    passing = comeLoose(held.from, { x: held.box.x + by.x, y: held.box.y + by.y });
    if (isBound(held.from)) {
      dress();
      passing = { ...passing, x: Math.round(hand.x - share * node.offsetWidth) };
    }
    dress();
    if (!handle.hasPointerCapture(held.pointer)) {
      handle.setPointerCapture(held.pointer);
    }
    hint(goalNow(hand));
  }
  function sizeOf(edge: Edge, box: Box): WindowPlacement {
    const isFreed = formNow() === "mark";
    return {
      ...(isFreed && comeLoose("mark", box)),
      ...sizeToKeep(isFreed ? "loose" : formNow(), box, edge, unitOf(node)),
      ...(isSheet() && { isFolded: false }),
    };
  }
  function pull(held: Hold, edge: Edge, hand: Point): void {
    held.hasBegun = true;
    passing = sizeOf(edge, pulled(held.box, edge, between(held.hand, hand)));
    dress();
  }
  function endPull(edge: Edge): void {
    const isPushedDown = (passing.sheetHeight ?? leastSheet) < leastSheet * foldsBelow;
    put(isPushedDown ? { isFolded: true } : sizeOf(edge, boxOf(node)));
  }
  function letHold(
    grip: HTMLElement,
    move: (held: Hold, hand: Point) => void,
    end: (held: Hold, hand: Point) => void,
  ): void {
    let last: Point = { x: 0, y: 0 };
    grip.addEventListener("mousedown", (event) => event.preventDefault());
    grip.addEventListener("pointercancel", giveUp);
    followDrag(grip, {
      take(event) {
        last = pointOf(event);
        hold = {
          pointer: event.pointerId,
          hand: last,
          box: boxOf(node),
          from: placeNow(),
          hasBegun: false,
          isGivenUp: false,
        };
        addEventListener("keydown", giveUpByKey, { capture: true });
      },
      move(_, event) {
        last = pointOf(event);
        if (hold && !hold.isGivenUp) {
          move(hold, last);
        }
      },
      release() {
        removeEventListener("keydown", giveUpByKey, { capture: true });
        const held = hold;
        hold = undefined;
        hint(undefined);
        if (held?.hasBegun && !held.isGivenUp) {
          end(held, last);
        }
      },
    });
  }
  function giveUp(): void {
    if (hold) {
      hold.isGivenUp = true;
      passing = {};
      hint(undefined);
      dress();
    }
  }
  function giveUpByKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      giveUp();
    }
  }

  letHold(
    handle,
    (held, hand) => {
      if (isSheet()) {
        pull(held, sheetEdge, hand);
      } else if (!narrowWindow.matches) {
        moveTo(held, hand);
      }
    },
    (held, hand) => {
      if (isSheet()) {
        endPull(sheetEdge);
        return;
      }
      const goal = goalNow(hand);
      put(goal === "loose" ? comeLoose(held.from, boxOf(node)) : dockAt(goal));
    },
  );
  for (const edge of edges) {
    const grip = make("i", { class: "edge", "data-across": edge.across, "data-down": edge.down });
    letHold(
      grip,
      (held, hand) => pull(held, edge, hand),
      () => endPull(edge),
    );
    node.append(grip);
  }
  handle.addEventListener("dblclick", () => {
    if (!narrowWindow.matches) {
      goTo(placeNow() === "loose" ? (now().lastPlace ?? start) : "loose");
    }
  });
  node.addEventListener("keydown", (event) => {
    const step = steps[event.key];
    if (!step || event.target !== node) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const far = event.shiftKey ? farStep : nearStep;
    const [across, down] = [step[0] * far, step[1] * far];
    const box = boxOf(node);
    if (event.altKey) {
      const edge: Edge = across === 0 ? { across: 0, down: 1 } : { across: 1, down: 0 };
      put(sizeOf(edge, pulled(box, edge, { x: across, y: down })));
    } else if (!(isSheet() || isBound(placeNow()))) {
      const at = keptInside({ x: box.x + across, y: box.y + down }, box, roomNow());
      put(comeLoose(placeNow(), at));
    }
  });
  const ownSize = new ResizeObserver(() => {
    node.style.setProperty("--own-height", `${node.offsetHeight}px`);
  });
  ownSize.observe(node);
  narrowWindow.addEventListener("change", dress);
  dress();
  return {
    signs,
    at: placeNow,
    form: formNow,
    isFolded,
    goTo,
    dress,
    stop(): void {
      ownSize.disconnect();
      narrowWindow.removeEventListener("change", dress);
    },
    fold: (folds: boolean): void => put({ isFolded: folds }),
    stepAside,
    unfoldForNow,
    foldForNow,
    startAt(place: DockedPlace): void {
      if (place !== start) {
        start = place;
        dress();
      }
    },
    show(next: WindowPlacement = {}): void {
      const text = JSON.stringify(next);
      if (text !== given) {
        given = text;
        kept = next;
        dress();
      }
    },
  };
}
export type Dock = ReturnType<typeof openDock>;
