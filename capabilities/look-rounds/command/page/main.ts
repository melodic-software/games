import { make, openScreen, reasonOf } from "@melodic-software/screen-parts";

import { openAnswerSaving } from "./answer/save-answer.ts";
import { openRound } from "./round/open-round.ts";
import { openTroubleLine } from "./round/trouble.ts";
import { word } from "./words/own.ts";

const styles = [
  "round/round",
  "options/options",
  "pictures/pictures",
  "pictures/close-look",
  "pictures/spots",
  "answer/answer",
  "game/game",
  "result/result",
];
const screen = openScreen({
  name: "choose-look",
  styles: styles.map((name) => new URL(`./${name}.css`, import.meta.url).href),
});

async function open(): Promise<void> {
  const trouble = openTroubleLine();
  const saver = await openAnswerSaving((problem) => trouble.show(problem, saver.plan.isPractice));
  document.title = saver.plan.title;
  await openRound({ screen, saver, trouble: trouble.node });
}

open().catch((error: unknown) => {
  screen.add(
    make(
      "main",
      { class: "message", role: "alert" },
      make("h1", { class: "title" }, word("page.notOpened")),
      make("p", {}, reasonOf(error)),
    ),
  );
  throw error;
});
