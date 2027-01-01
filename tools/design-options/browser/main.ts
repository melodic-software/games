import { make, openScreen, reasonOf } from "@melodic-software/design-system";

import type { BlindOpening } from "../core/blind-round.ts";
import type { Opening } from "../core/plan.ts";
import { openAnswerSaving } from "./answer/save-answer.ts";
import { post, refuseTrouble, type Trouble } from "./answer/send-answers.ts";
import { openBlindRound } from "./blind/blind-round.ts";
import { withMediaInside } from "./blind/media-inside.ts";
import { openRound } from "./open-round.ts";
import { openTroubleLine } from "./save-error-banner.ts";
import { word } from "./strings.ts";

const styles = [
  "navigation/navigation",
  "options/options",
  "media/images",
  "media/zoomed-image",
  "answer/annotations",
  "answer/answer",
  "live-preview/live-preview",
  "summary/summary",
  "blind/blind",
];
const screen = openScreen({
  name: "choose-look",
  styles: styles.map((name) => new URL(`./${name}.css`, import.meta.url).href),
});

async function open(): Promise<void> {
  const trouble = openTroubleLine();
  const response = await refuseTrouble(await post("/opening", {}));
  const opening: Opening | BlindOpening = await response.json();
  const { isPractice, title } = opening.plan;
  document.title = title;
  if ("isBlind" in opening) {
    const tell = (problem: Trouble | undefined): void =>
      trouble.show(problem, { isPractice, isBlind: true });
    const plan = await withMediaInside(opening.plan);
    await openBlindRound({ screen, opening: { ...opening, plan }, trouble: trouble.node, tell });
    return;
  }
  const saver = await openAnswerSaving(opening, (problem) => trouble.show(problem, { isPractice }));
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
