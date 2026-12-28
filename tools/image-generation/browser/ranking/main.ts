import { cap, isStill, make, openScreen, say } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";

import { type Outcome, outcomeOf } from "./answer.ts";
import { askResult, send } from "./api-client.ts";
import { openStrip } from "./header.ts";
import { explainsKeys } from "./hint-visibility.ts";
import { openGuide } from "./key-hints.ts";
import { type Command, commandFrom } from "./keyboard-shortcuts.ts";
import { type Fallen, fallenNumber, lateMeaning } from "./late-key.ts";
import type { Opening } from "./messages.ts";
import { openResult } from "./result.ts";
import { openSaving } from "./save-answer.ts";
import { openSession } from "./session.ts";
import { openStage } from "./stage.ts";
import { questionFor, word } from "./strings.ts";
import { openWinners } from "./winners.ts";

const screen = openScreen({
  name: "rank-pictures",
  styles: ["./header.css", "./page.css"].map((file) => new URL(file, import.meta.url).href),
});
const { visit, sets }: Opening = await (await send("visits", {})).json();
const idsOf = (set: number): string[] => sets[set]?.pictures.map(({ id }) => id) ?? [];
const session = openSession(
  sets.map(({ answer, at }, index) => ({ pictures: idsOf(index), answer, at })),
);
const stage = openStage(
  sets.map(({ pictures }) => pictures),
  (number) => take({ does: "press", number }),
);
const guide = openGuide(
  stage,
  sets.map(({ pictures }) => pictures.length),
  take,
);
const winners = openWinners(sets.length);
const strip = openStrip(winners.node, take);
const result = openResult(take);
const trouble = make("p", { class: "trouble", role: "alert", hidden: true });
const page = make(
  "div",
  { class: "ranking takes-hands" },
  strip.node,
  trouble,
  stage.node,
  result.node,
);
const saving = openSaving(visit, (problem) => {
  say(trouble, problem);
  trouble.hidden = problem === "";
  obeyWaiting();
});

const waitingUntilSeen: { readonly command: Command; readonly at: number }[] = [];
let fallen: Fallen | undefined;
let isSeen = false;
let isChoosingFavorite = false;
let settling = Promise.resolve();
let guideWish: boolean | undefined;
let lastSaved = Math.max(0, ...sets.map(({ at }) => at));

const outcomeFor = (set: number): Outcome => outcomeOf(idsOf(set), session.answerOf(set));
const setsToAsk = sets.map(({ pictures }, index) => ({
  pictures: pictures.length,
  wasOpen: outcomeFor(index).state === "begun",
}));
const hasGuide = (set: number): boolean => guideWish ?? explainsKeys(set, setsToAsk);
const roomFor = (set: number) => guide.roomFor(set, hasGuide(set));

function drawMarks(set: number): void {
  const answer = session.answerOf(set);
  stage.mark(set, answer, isChoosingFavorite);
  if (set === session.current()) {
    strip.ask(questionFor(idsOf(set).length, answer, isChoosingFavorite));
  }
}

function drawWinners(): void {
  winners.show(
    sets.map((_set, index) => outcomeFor(index)),
    session.current(),
  );
}

function settle(set: number): void {
  const cell = winners.cellOf(set);
  const { ending } = session.answerOf(set);
  if (cell && ending !== "skip" && !isStill(screen.host)) {
    stage.mark(set, { presses: outcomeFor(set).ranked, ending }, false);
    winners.land(set);
    settling = stage.settle(set, cell);
  }
}

function showView(set: number | undefined): void {
  const isComingBack = stage.node.hidden && set !== undefined;
  stage.node.hidden = set === undefined;
  result.node.hidden = set !== undefined;
  strip.showPlace(set, sets.length);
  if (isComingBack) {
    guide.measure();
  }
}

async function showResult(): Promise<void> {
  await Promise.all([saving.settled(), settling]);
  if (trouble.hidden && session.current() === undefined) {
    const reveal = await askResult();
    showView(undefined);
    result.show(reveal);
    document.title = word("title.result");
    strip.ask(document.title);
    isSeen = true;
    obeyWaiting();
  }
}

async function showSet(set: number): Promise<void> {
  showView(set);
  document.title = word("title.ranking");
  guide.show(set, hasGuide(set));
  const seen = stage.show(set);
  stage.fitAll(roomFor);
  drawMarks(set);
  await seen;
  if (session.current() === set) {
    isSeen = true;
    obeyWaiting();
  }
}

function draw(): void {
  const set = session.current();
  drawWinners();
  isSeen = false;
  void (set === undefined ? showResult() : showSet(set));
}

async function finish(): Promise<void> {
  isSeen = false;
  await saving.settled();
  saving.dispose();
  const answer = await send("finish", {}).catch(() => undefined);
  const isDone = answer?.ok ?? false;
  document.title = word(isDone ? "end.finished" : "end.stopped");
  page.replaceWith(
    make(
      "main",
      { class: "message" },
      make("h1", { class: "title" }, document.title),
      make("p", {}, word(isDone ? "end.saved" : "end.savedBefore")),
      isDone
        ? winners.node
        : cap({ words: word("end.tryAgain"), icon: "reset" }, () => location.reload(), "go"),
    ),
  );
}

function save(set: number): void {
  lastSaved = Math.max(Date.now(), lastSaved + 1);
  saving.save({ set, answer: session.answerOf(set), at: lastSaved });
}

function change(set: number | undefined, before: number | undefined): void {
  if (set === undefined) {
    return;
  }
  isChoosingFavorite = false;
  save(set);
  if (session.current() === before && before !== undefined) {
    drawMarks(before);
    drawWinners();
  } else {
    if (set === before) {
      settle(set);
    }
    draw();
  }
}

function press(number: number, at: number): void {
  const set = session.current();
  const picture = set === undefined ? undefined : idsOf(set)[number - 1];
  if (set === undefined || !picture) {
    return;
  }
  change(session.press({ picture, favorite: isChoosingFavorite }), set);
  if (session.current() !== set) {
    const last = fallenNumber(idsOf(set), session.answerOf(set).presses);
    fallen = last === undefined ? undefined : { set, number: last, at };
  }
}

function chooseFavorite(isWanted: boolean): void {
  const set = session.current();
  if (set !== undefined) {
    isChoosingFavorite = isWanted;
    drawMarks(set);
  }
}

function obeyLate(command: Command, at: number): boolean {
  const before = fallen;
  fallen = undefined;
  const meaning = lateMeaning(command, before, at);
  if (before && meaning === "refuses") {
    change(session.refuseFallen(before.set), session.current());
  }
  return meaning !== "not-late";
}

function obeyOnResult({ does }: Command): void {
  if (does === "undo") {
    change(session.undo(), undefined);
  } else if (does === "ask-skipped-again") {
    session.askSkippedAgain().forEach(save);
    draw();
  } else if (does === "finish") {
    void finish();
  }
}

function obeyOnSet(command: Command, set: number, at: number): void {
  switch (command.does) {
    case "press":
      press(command.number, at);
      break;
    case "none-left":
    case "skip":
      change(session.end(command.does), set);
      break;
    case "undo":
      if (isChoosingFavorite) {
        chooseFavorite(false);
      } else {
        change(session.undo(), set);
      }
      break;
    case "favorite":
      chooseFavorite(!isChoosingFavorite);
      break;
    case "guide":
      guideWish = !hasGuide(set);
      draw();
      break;
    case "ask-skipped-again":
    case "finish":
      break;
  }
}

function obeyWaiting(): void {
  while (isSeen && trouble.hidden && waitingUntilSeen.length > 0) {
    const next = waitingUntilSeen.shift();
    const set = session.current();
    if (!next || obeyLate(next.command, next.at)) {
      continue;
    }
    if (set === undefined) {
      obeyOnResult(next.command);
    } else {
      obeyOnSet(next.command, set, next.at);
    }
  }
}

function take(command: Command, at = performance.now()): void {
  waitingUntilSeen.push({ command, at });
  obeyWaiting();
}

const isForButton = (event: KeyboardEvent): boolean =>
  [" ", "Enter"].includes(event.key) &&
  event.composedPath().some((one) => one instanceof HTMLButtonElement);

addEventListener(
  "keydown",
  (event) => {
    const command = isForButton(event) ? undefined : commandFrom(event);
    if (!command || !page.isConnected) {
      return;
    }
    if (session.current() !== undefined && [" ", "Backspace"].includes(event.key)) {
      event.preventDefault();
    }
    take(command, event.timeStamp);
  },
  { capture: true },
);
addEventListener("resize", () => {
  if (session.current() !== undefined) {
    guide.measure();
    stage.fitAll(roomFor);
  }
});

document.documentElement.lang = languageNow();
await screen.ready;
screen.add(page);
result.node.hidden = true;
guide.measure();
draw();
