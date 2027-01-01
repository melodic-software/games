import type { DesignAnswer } from "../core/answer.ts";
import { answeredIn } from "../core/blind-round.ts";
import type { Comparison } from "../core/generated/design-answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import {
  countIn,
  type EventsGiven,
  lookEvent,
  quoted,
  usualPauseMilliseconds,
} from "./answer-events.ts";

const listOf = new Intl.ListFormat("en", { type: "conjunction" });

function sentenceOf({ question, options, preference, words }: Comparison): string {
  const named = (which: (id: string) => boolean): string[] =>
    options.filter(({ id }) => which(id)).map(({ name, letter }) => `${name} (${letter})`);
  const chosen = preference?.says === "prefers" ? preference.option : undefined;
  const choice =
    chosen === undefined
      ? `No difference between ${listOf.format(named(() => true))}.`
      : `${named((id) => id === chosen).join()}, not ${listOf.format(named((id) => id !== chosen))}.`;
  return [question, choice, ...(words.trim() ? [quoted(words)] : [])].join(" ");
}

export function openBlindEvents({
  plan,
  file,
  tell,
  pauseMilliseconds = usualPauseMilliseconds,
}: EventsGiven) {
  let told: DesignAnswer | undefined;
  let now: DesignAnswer | undefined;
  let timer: NodeJS.Timeout | undefined;

  const answeredNow = (answer: DesignAnswer | undefined): number =>
    answeredIn(answer?.comparisons ?? []);
  const dataNow = (): DesignRoundEvent => ({
    round: plan.id,
    answered: answeredNow(now),
    of: plan.questions.length,
    isFinished: now?.isFinished ?? false,
    ...(now?.isFinished && { comparisons: now.comparisons ?? [] }),
    file,
  });
  const wordsIn = (answer: DesignAnswer | undefined): string =>
    JSON.stringify([answer?.words, answer?.comparisons?.map(({ words }) => words)]);
  const all = (): string =>
    [
      ...(now?.comparisons ?? []).map(sentenceOf),
      ...(now?.words.trim() ? [`About the whole round: ${quoted(now.words)}`] : []),
      `All of it: ${file}`,
    ].join(" ");

  function tellChanges(): void {
    clearTimeout(timer);
    const round = dataNow();
    if (now?.isFinished && !told?.isFinished) {
      tell(lookEvent("finished", `${plan.title} is finished, ${countIn(round)}. ${all()}`, round));
    } else if (now?.isFinished && wordsIn(now) !== wordsIn(told)) {
      tell(lookEvent("answered", `${plan.title} has other words now. ${all()}`, round));
    } else if (!now?.isFinished && answeredNow(now) !== answeredNow(told)) {
      tell(lookEvent("answered", `${plan.title}: ${countIn(round)}.`, round));
    }
    told = now;
  }
  return {
    begin(answer: DesignAnswer): void {
      if (now) {
        tellChanges();
      }
      told = answer;
      now = answer;
    },
    hear(answer: DesignAnswer): void {
      const isWordsOnly = Boolean(now?.isFinished);
      now = answer;
      clearTimeout(timer);
      if (isWordsOnly) {
        timer = setTimeout(tellChanges, pauseMilliseconds);
      } else {
        tellChanges();
      }
    },
    close(): ToolEvent {
      if (now) {
        tellChanges();
      }
      const round = dataNow();
      const state = round.isFinished ? "finished" : "not finished";
      return lookEvent("closed", `${plan.title} is closed, ${state}, ${countIn(round)}.`, round);
    },
  };
}
