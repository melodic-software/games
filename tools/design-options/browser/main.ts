import { make, openScreen, reasonOf } from "@melodic-software/design-system";

import { openAnswerSaving } from "./answer/save-answer.ts";
import { openRound } from "./open-round.ts";
import { openTroubleLine } from "./save-error-banner.ts";
import { word } from "./strings.ts";

const styles = [
  "navigation/navigation",
  "options/options",
  "media/images",
  "media/zoomed-image",
  "media/pages",
  "answer/annotations",
  "answer/answer",
  "live-preview/live-preview",
  "summary/summary",
];
const screen = openScreen({
  name: "open-design-round",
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
