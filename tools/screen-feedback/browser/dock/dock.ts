import { followDrag, make, say, unitOf, watchSizes } from "@melodic-software/design-system";

import {
  beginsDrag,
  corners,
  dockAt,
  type Edge,
  type Form,
  floatFrom,
  gap,
  isBound,
  keptInside,
  landing,
  type Position,
  pulled,
  sides,
  sizeToKeep,
  type Taken,
  towardsMiddle,
} from "../../core/docking.ts";
import { riseAbove } from "../../core/free-corner.ts";
import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import type { Box, Point } from "../../core/shapes.ts";
import { arrows } from "../keys.ts";
import { word } from "../strings.ts";
import { boxOf } from "../surface/box-of.ts";
import type { Corners } from "./corners.ts";

const narrow = "(width < 480px)";
const sheetEdge: Edge = { across: 0, down: -1 };
const edges: readonly Edge[] = ([-1, 0, 1] as const).flatMap((across) =>
  ([-1, 0, 1] as const).flatMap((down) => (across === 0 && down === 0 ? [] : [{ across, down }])),
);
const nearStep = 12;
const farStep = 48;
const collapsesBelow = 0.8;
const leastSheet = 13.5;

const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
const between = (from: Point, to: Point): Point => ({ x: to.x - from.x, y: to.y - from.y });

type DockedPosition = Exclude<Position, "floating">;
interface Dressed {
  readonly position: Position;
  readonly isCollapsed: boolean;
  readonly isAtFoot: boolean;
}
interface Dockable {
  readonly name: string;
  readonly title: string;
  readonly node: HTMLElement;
  readonly handle: HTMLElement;
  readonly corners: Corners;
  readonly offers: readonly Position[];
  readonly start: DockedPosition;
  readonly panel?: () => Box;
  readonly taken?: (at: Position) => Taken;
  readonly standAtMark?: () => void;
  readonly keep: (change: WindowPlacement) => void;
  readonly dressed: (now: Dressed) => void;
}
interface Goal {
  readonly position: Position;
  readonly takenBy?: string;
}
interface Hold {
  readonly pointer: number;
  readonly hand: Point;
  readonly box: Box;
  readonly from: Position;
  hasBegun: boolean;
  isGivenUp: boolean;
}

export function openDock({
  name,
  title,
  node,
  handle,
  corners: cornersInUse,
  offers,
  start: startAtFirst,
  panel,
  taken = () => ({}),
  standAtMark,
  keep,
  dressed,
}: Dockable) {
  const narrowWindow = matchMedia(narrow);
  const isSheet = (): boolean => !panel && narrowWindow.matches;
  const preview = make("div", { class: "docked landing", hidden: true });
  const goals = [...corners, ...sides].map((position) =>
    make("i", { class: "dock-goal", "data-goal": position }),
  );
  const says = make("output", { class: "dock-says" });
  const signs = make("div", { class: "docking-signs" }, ...goals, preview, says);
  let start = startAtFirst;
  let clear: Box | undefined;
  let kept: WindowPlacement = {};
  let passing: WindowPlacement = {};
  let given = "";
  let hold: Hold | undefined;
  let isCollapsedForNow: boolean | undefined;
  let isAside = false;
  let wasAside = false;

  const now = (): WindowPlacement => ({ ...kept, ...passing });
  let drawn = "";
  const place = cornersInUse.enter({
    name,
    title,
    wants() {
      const { position = start } = kept;
      if (panel && narrowWindow.matches) {
        return "panel";
      }
      return offers.includes(position) ? position : start;
    },
    follow,
  });
  const positionNow = (): Position => passing.position ?? place.position();
  const toDraw = (): string => JSON.stringify([positionNow(), taken(positionNow())]);
  function follow(): void {
    if (toDraw() !== drawn) {
      dress();
    }
  }
  const isCollapsed = (): boolean =>
    !panel && (isCollapsedForNow ?? (isAside || (now().isCollapsed ?? true)));
  function expandForNow(isWanted: boolean): void {
    if (isWanted !== (isCollapsedForNow === false)) {
      isCollapsedForNow = isWanted ? false : undefined;
      dress();
    }
  }
  function collapseForNow(): void {
    isCollapsedForNow = true;
    dress();
  }
  function stepAside(isWanted: boolean): void {
    if (isWanted !== wasAside) {
      wasAside = isWanted;
      isAside = isWanted;
      isCollapsedForNow = isWanted ? undefined : isCollapsedForNow;
      dress();
    }
  }
  const formNow = (): Form => (isSheet() ? "sheet" : positionNow());
  const roomNow = (): Box => boxOf(signs);

  function wear(one: HTMLElement, { position = start, ...sizes }: WindowPlacement): void {
    one.dataset.position = position;
    const { x, y, width, height, sideWidth, bottomHeight, sheetHeight } = sizes;
    const beside = taken(position);
    const pixels = (length = 0): string | undefined => (length > 0 ? `${length}px` : undefined);
    const lines = {
      "--taken-left": pixels(beside.left),
      "--taken-right": pixels(beside.right),
      "--taken-bottom": pixels(beside.bottom),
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
    const position = positionNow();
    drawn = toDraw();
    node.classList.toggle("docked", position !== "panel");
    if (position === "panel") {
      node.removeAttribute("tabindex");
    } else {
      node.tabIndex = 0;
    }
    wear(node, { ...now(), position });
    node.toggleAttribute("data-collapsed", isCollapsed());
    const isAtFoot = isSheet() || position.startsWith("bottom");
    dressed({ position, isCollapsed: isCollapsed(), isAtFoot });
    node.style.setProperty("--own-height", `${node.offsetHeight}px`);
    const rise = isSheet() && isCollapsed() ? riseAbove(clear, node.offsetHeight, roomNow()) : 0;
    node.style.setProperty("--rise", rise > 0 ? `${rise}px` : null);
    if (position === "mark") {
      standAtMark?.();
    } else {
      for (const name of ["left", "top", "max-width", "max-height"]) {
        node.style.removeProperty(name);
      }
    }
    place.moved();
  }
  function put(change: WindowPlacement): void {
    kept = { ...kept, ...change };
    isCollapsedForNow = change.isCollapsed === undefined ? isCollapsedForNow : undefined;
    isAside &&= change.isCollapsed === undefined;
    passing = {};
    dress();
    keep(change);
  }
  function goTo(position: Position): void {
    if (position !== "floating") {
      put(dockAt(position));
      return;
    }
    const { x, y } = now();
    const at =
      x === undefined || y === undefined ? towardsMiddle(boxOf(node), roomNow()) : { x, y };
    const from = positionNow();
    passing = floatFrom(from, at);
    dress();
    put(floatFrom(from, keptInside(at, boxOf(node), roomNow(), gap)));
  }
  function hint(to?: Goal): void {
    const goal = to?.position;
    signs.toggleAttribute("data-on", goal !== undefined);
    preview.hidden = goal === undefined || goal === "floating" || goal === "panel";
    node.toggleAttribute("data-held", goal !== undefined);
    if (goal === undefined) {
      return;
    }
    for (const one of goals) {
      const offered = offers.find((position) => position === one.dataset.goal);
      one.hidden = offered === undefined || place.takenBy(offered) !== undefined;
    }
    const title = to?.takenBy;
    say(says, title === undefined ? word(`dock.${goal}`) : word("dock.taken", { title }));
    wear(says, now());
    wear(preview, { ...now(), position: goal });
    preview.style.setProperty("--own-height", `${node.offsetHeight}px`);
    const firstWidth = "--first-width";
    preview.style.setProperty(firstWidth, getComputedStyle(node).getPropertyValue(firstWidth));
  }

  function goalNow(hand: Point): Goal {
    const position = landing({
      hand,
      box: boxOf(node),
      room: roomNow(),
      positions: offers,
      panel: panel?.(),
      taken,
    });
    const takenBy = place.takenBy(position);
    return takenBy === undefined ? { position } : { position: "floating", takenBy };
  }
  function moveTo(held: Hold, hand: Point): void {
    const by = between(held.hand, hand);
    held.hasBegun ||= beginsDrag(held.from, by);
    if (!held.hasBegun) {
      return;
    }
    const share = (held.hand.x - held.box.x) / held.box.width;
    passing = floatFrom(held.from, { x: held.box.x + by.x, y: held.box.y + by.y });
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
      ...(isFreed && floatFrom("mark", box)),
      ...sizeToKeep(isFreed ? "floating" : formNow(), box, edge, unitOf(node)),
      ...(isSheet() && { isCollapsed: false }),
    };
  }
  function pull(held: Hold, edge: Edge, hand: Point): void {
    held.hasBegun = true;
    passing = sizeOf(edge, pulled(held.box, edge, between(held.hand, hand)));
    dress();
  }
  function endPull(edge: Edge): void {
    const isPushedDown = (passing.sheetHeight ?? leastSheet) < leastSheet * collapsesBelow;
    put(isPushedDown ? { isCollapsed: true } : sizeOf(edge, boxOf(node)));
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
          from: positionNow(),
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
        hint();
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
      hint();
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
      const { position } = goalNow(hand);
      put(position === "floating" ? floatFrom(held.from, boxOf(node)) : dockAt(position));
    },
  );
  for (const edge of edges) {
    const grip = make("i", {
      class: "resize-handle",
      "data-across": edge.across,
      "data-down": edge.down,
    });
    letHold(
      grip,
      (held, hand) => pull(held, edge, hand),
      () => endPull(edge),
    );
    node.append(grip);
  }
  handle.addEventListener("dblclick", () => {
    if (!narrowWindow.matches) {
      const { lastDockPosition = start } = now();
      goTo(positionNow() === "floating" ? place.free(lastDockPosition) : "floating");
    }
  });
  function resizeBy(across: number, down: number): void {
    const edge: Edge = across === 0 ? { across: 0, down: 1 } : { across: 1, down: 0 };
    passing = sizeOf(edge, pulled(boxOf(node), edge, { x: across, y: down }));
    dress();
    put(sizeOf(edge, boxOf(node)));
  }
  function comeToFront(): void {
    if (node.classList.contains("docked")) {
      const root = node.getRootNode() as ShadowRoot;
      root.querySelector("[data-in-front]")?.removeAttribute("data-in-front");
      node.toggleAttribute("data-in-front", true);
    }
  }
  node.addEventListener("pointerdown", comeToFront);
  node.addEventListener("focusin", comeToFront);
  node.addEventListener("keydown", (event) => {
    const step = arrows[event.key];
    if (!step || event.target !== node) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const far = event.shiftKey ? farStep : nearStep;
    const [across, down] = [step[0] * far, step[1] * far];
    const box = boxOf(node);
    if (event.altKey) {
      resizeBy(across, down);
    } else if (!(isSheet() || isBound(positionNow()))) {
      const at = keptInside({ x: box.x + across, y: box.y + down }, box, roomNow());
      put(floatFrom(positionNow(), at));
    }
  });
  const ownSize = watchSizes(() => {
    node.style.setProperty("--own-height", `${node.offsetHeight}px`);
  });
  ownSize.observe(node);
  narrowWindow.addEventListener("change", dress);
  dress();
  return {
    signs,
    at: positionNow,
    takenBy: place.takenBy,
    follow,
    form: formNow,
    isCollapsed,
    goTo,
    resizeBy,
    dress,
    stop(): void {
      ownSize.disconnect();
      narrowWindow.removeEventListener("change", dress);
    },
    collapse: (isCollapsed: boolean): void => put({ isCollapsed }),
    stepAside,
    expandForNow,
    collapseForNow,
    startAt(position: DockedPosition, leavesFree: Box | undefined): void {
      if (position !== start || JSON.stringify(leavesFree) !== JSON.stringify(clear)) {
        start = position;
        clear = leavesFree;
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
