import { openScreen } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";

import { type Outcome, outcomeOf } from "./answer.ts";
import { send } from "./api-client.ts";
import { type Command, commandFrom } from "./keyboard-shortcuts.ts";
import { type Fallen, fallenNumber, lateMeaning } from "./late-key.ts";
import type { Opening } from "./messages.ts";
import { openRankingView } from "./ranking-view.ts";
import { openSaving } from "./save-answer.ts";
import { openSession } from "./session.ts";

const screen = openScreen({
  name: "rank-pictures",
  styles: ["./header.css", "./page.css"].map((file) => new URL(file, import.meta.url).href),
});
const { visit, sets }: Opening = await (await send("visits", {})).json();
const idsOf = (set: number): string[] => sets[set]?.pictures.map(({ id }) => id) ?? [];
const session = openSession(
  sets.map(({ answer, at }, index) => ({ pictures: idsOf(index), answer, at })),
);
const outcomeFor = (set: number): Outcome => outcomeOf(idsOf(set), session.answerOf(set));

const view = openRankingView({
  screen,
  sets,
  session,
  idsOf,
  outcomeFor,
  take,
  settledSaving: () => saving.settled(),
});
const saving = openSaving(visit, (problem) => {
  view.showTrouble(problem);
  obeyWaiting();
});

const waitingUntilSeen: { readonly command: Command; readonly at: number }[] = [];
let fallen: Fallen | undefined;
let isSeen = false;
let isChoosingFavorite = false;
let lastSaved = Math.max(0, ...sets.map(({ at }) => at));

function markSeen(): void {
  isSeen = true;
  obeyWaiting();
}

function draw(): void {
  isSeen = false;
  view.draw(isChoosingFavorite, markSeen);
}

async function finish(): Promise<void> {
  isSeen = false;
  await saving.settled();
  saving.dispose();
  const answer = await send("finish", {}).catch(() => undefined);
  view.showFinished(answer?.ok ?? false);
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
    view.drawMarks(before, isChoosingFavorite);
    view.drawWinners();
  } else {
    if (set === before) {
      view.settle(set);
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
    view.drawMarks(set, isChoosingFavorite);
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
      view.toggleGuide(set);
      draw();
      break;
    case "ask-skipped-again":
    case "finish":
      break;
  }
}

function obeyWaiting(): void {
  while (isSeen && view.isTroubleHidden() && waitingUntilSeen.length > 0) {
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
    if (!command || !view.page.isConnected) {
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
    view.fitOnResize();
  }
});

document.documentElement.lang = languageNow();
await screen.ready;
screen.add(view.page);
view.hideResult();
view.measureGuide();
draw();
