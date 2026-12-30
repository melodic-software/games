import type { Push, Snapshot } from "../core/contracts.ts";
import { emptyState, merge, type State, statusOf } from "../core/log.ts";
import { threadsThatLeft } from "../core/query.ts";
import { shownAfter } from "../core/snapshot.ts";
import type { Names } from "../core/wire.ts";
import { openDesk } from "./desk/desk.ts";
import { openHost } from "./desk/host.ts";
import { buildWall } from "./desk/wall.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";
import type { PanelSlice, View } from "./slice.ts";
import { pointer, pointKey, tool } from "./slices/point/point.ts";
import { presence } from "./slices/presence/presence.ts";
import { send } from "./slices/send/send.ts";
import { thread } from "./slices/thread/thread.ts";
import { write } from "./slices/write/write.ts";
import { addressHere } from "./surface/describe.ts";
import { type Mark, markLayer } from "./surface/draw-marks.ts";

declare const NAMES: Names;

const slices: readonly PanelSlice[] = [presence, pointKey, write, thread, send];
const isOutermost = window === top;
const shortcut = { altKey: true, shiftKey: true, code: "KeyF" };

function start(): void {
  const over = new AbortController();
  const { signal } = over;
  const session = sessionOverDriver(NAMES, leave);
  const holdWorld = pageWorld(NAMES.world);
  const host = openHost(signal);
  const pointing = pointer(host.host, session, signal);
  const marks = markLayer();
  let view: View | undefined;
  let marked: Mark["spot"] | undefined;

  buildWall({ host: host.host, root: host.root, takesKey, takesPointer, signal });

  function takesKey(event: KeyboardEvent): boolean {
    const { altKey, shiftKey, ctrlKey, metaKey, code, key } = event;
    const isOn = view?.tool !== undefined;
    if (altKey === shortcut.altKey && shiftKey === shortcut.shiftKey && code === shortcut.code) {
      session.useTool(isOn ? undefined : tool);
      return true;
    }
    if (!isOn || ctrlKey || metaKey || altKey || key === "Tab" || /^F\d+$/.test(key)) {
      return false;
    }
    event.preventDefault();
    if (key === "Escape") {
      closeInnermost();
    } else {
      pointing.press(event);
    }
    return true;
  }
  function takesPointer(event: Event): boolean {
    const isOn = view?.tool !== undefined;
    if (isOn) {
      pointing.follow(event);
    }
    return isOn;
  }
  function closeInnermost(): void {
    if (desk?.drafts.now()) {
      void desk.drafts.close();
    } else {
      session.useTool(undefined);
    }
  }

  const desk = isOutermost ? openDesk({ ...host, session, slices }) : undefined;
  host.root.prepend(...pointing.nodes, marks.node);
  host.root.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape" && view?.tool !== undefined) {
      closeInnermost();
    }
  });

  function show(snapshot: Snapshot, state: State): void {
    const isHeld = view !== undefined && isBusy(view);
    view = { ...snapshot, state };
    if (isBusy(view) !== isHeld) {
      holdWorld(isBusy(view));
    }
    pointing.show(view);
    desk?.show(view);
    drawMarks();
  }
  function drawMarks(): void {
    if (view) {
      marks.show(marksHere(view, marked));
    }
  }

  function hear(push: Push): void {
    if (push.type === "snapshot") {
      show(push.snapshot, merge(emptyState, push.snapshot.facts));
    } else if (push.type === "mark") {
      marked = push.made.mark.spot;
      desk?.mark(push.made);
      drawMarks();
    } else if (view) {
      const { state, ...snapshot } = view;
      if (push.type === "editor" && !push.isOpen) {
        marked = undefined;
      }
      show(shownAfter(snapshot, push), push.type === "fact" ? merge(state, [push.fact]) : state);
    }
  }

  function begin(): void {
    host.open();
    if (isOutermost) {
      void host.loadLetters();
    }
    session.open(hear, signal);
  }
  function leave(): void {
    over.abort();
    holdWorld(false);
    if (view) {
      const { tool: _ended, ...last } = view;
      pointing.show(last);
    }
    marks.stop();
    desk?.stop();
    host.close();
  }

  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", begin, { once: true, signal });
  } else {
    begin();
  }
}

const isBusy = ({ tool: active, isEditorOpen }: View): boolean =>
  active !== undefined || isEditorOpen;

function marksHere(view: View, marked: Mark["spot"] | undefined): Mark[] {
  const { state, unsent, numberedComments } = view;
  const left = new Set(threadsThatLeft(state).map(({ comment }) => comment.id));
  const sent = [...state.threads.values()]
    .filter(({ comment }) => !left.has(comment.id))
    .map((one) => ({ comment: one.comment, status: statusOf(one) as string }));
  const fresh = unsent.flatMap((item) =>
    item.motivation === "commenting" && !state.threads.has(item.id)
      ? [{ comment: item, status: "unsent" }]
      : [],
  );
  const known = [...sent, ...fresh].flatMap(({ comment, status }) =>
    comment.target.map((spot) => ({
      spot,
      status,
      number: numberedComments.indexOf(comment.id) + 1,
    })),
  );
  const isKnown = known.some(({ spot }) => spot.id === marked?.id);
  const all: Mark[] = marked && !isKnown ? [...known, { spot: marked, status: "unsent" }] : known;
  return all.filter(
    ({ spot }) =>
      spot.selector !== undefined &&
      spot.source === addressHere() &&
      (spot.scope === undefined) === isOutermost,
  );
}

start();
