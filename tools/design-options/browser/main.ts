import { make, openScreen, reasonOf } from "@melodic-software/design-system";

import { type BlindOpening, filesAddress } from "../core/blind-round.ts";
import { fileMissing } from "../core/conflict-status.ts";
import type { Opening } from "../core/plan.ts";
import { openAnswerSaving } from "./answer/save-answer.ts";
import { post, refuseTrouble, type Trouble } from "./answer/send-answers.ts";
import { openBlindRound } from "./blind/blind-round.ts";
import { hearNews } from "./hear-news.ts";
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
  "blind/blind",
];
const screen = openScreen({
  name: "open-design-round",
  styles: styles.map((name) => new URL(`./${name}.css`, import.meta.url).href),
});

const notOpened = (reason: string): HTMLElement =>
  make(
    "main",
    { class: "message", role: "alert" },
    make("h1", { class: "title" }, word("page.notOpened")),
    make("p", {}, reason),
  );

async function askForOpening(): Promise<Response> {
  let response = await post("/opening", {});
  if (response.status !== fileMissing) {
    return refuseTrouble(response);
  }
  const message = notOpened(await response.text());
  screen.add(message);
  let change = Promise.withResolvers<void>();
  const stopHearing = hearNews(filesAddress, () => change.resolve());
  while (response.status === fileMissing) {
    await change.promise;
    change = Promise.withResolvers();
    response = await post("/opening", {}).catch(() => response);
  }
  stopHearing();
  message.remove();
  return refuseTrouble(response);
}

async function open(): Promise<void> {
  const trouble = openTroubleLine();
  const response = await askForOpening();
  const opening: Opening | BlindOpening = await response.json();
  const { isPractice, title } = opening.plan;
  document.title = title;
  if ("isBlind" in opening) {
    const tell = (problem: Trouble | undefined): void =>
      trouble.show(problem, { isPractice, isBlind: true });
    await openBlindRound({ screen, opening, trouble: trouble.node, tell });
    return;
  }
  const saver = openAnswerSaving(opening, (problem, isKept) =>
    trouble.show(problem, { isPractice, isKept }),
  );
  await openRound({ screen, saver, trouble: trouble.node });
}

open().catch((error: unknown) => {
  screen.add(notOpened(reasonOf(error)));
  throw error;
});
