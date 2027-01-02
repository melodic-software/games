import type { DesignAnswer } from "../core/answer.ts";
import { answeredIn } from "../core/blind-round.ts";
import type { Comparison } from "../core/generated/design-answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import { quoted } from "./answer-events.ts";
import { countIn, type EventsGiven, openEventFrame, roundEvent } from "./event-frame.ts";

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

const answeredNow = (answer: DesignAnswer | undefined): number =>
  answeredIn(answer?.comparisons ?? []);
const wordsIn = (answer: DesignAnswer): string =>
  JSON.stringify([answer.words, answer.comparisons?.map(({ words }) => words)]);

/** Until the end only the count is told, because the person may see the terminal. */
export function openBlindEvents({ file, ...given }: EventsGiven) {
  const { plan } = given;
  const dataOf = (answer: DesignAnswer | undefined): DesignRoundEvent => ({
    round: plan.id,
    answered: answeredNow(answer),
    of: plan.questions.length,
    isFinished: answer?.isFinished ?? false,
    ...(answer?.isFinished && { comparisons: answer.comparisons ?? [] }),
    file,
  });
  const allOf = ({ comparisons = [], words }: DesignAnswer): string =>
    [
      ...comparisons.map(sentenceOf),
      ...(words.trim() ? [`About the whole round: ${quoted(words)}`] : []),
      `All of it: ${file}`,
    ].join(" ");

  return openEventFrame({
    ...given,
    dataOf,
    eventsFor({ now, told }) {
      const round = dataOf(now);
      const count = countIn(round);
      if (!now.isFinished) {
        return answeredNow(now) === answeredNow(told)
          ? []
          : [roundEvent("answered", `${plan.title}: ${count}.`, round)];
      }
      if (!told?.isFinished) {
        return [
          roundEvent("finished", `${plan.title} is finished, ${count}. ${allOf(now)}`, round),
        ];
      }
      return wordsIn(now) === wordsIn(told)
        ? []
        : [roundEvent("answered", `${plan.title} has other words now. ${allOf(now)}`, round)];
    },
    isToldAtOnce: ({ told }) => !told?.isFinished,
  });
}
