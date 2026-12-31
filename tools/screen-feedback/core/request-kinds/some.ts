import { type Fault, type Mistake, placed } from "../mistake.ts";
import { repeatsIn } from "../repeats.ts";
import type { AskByKind, RequestKind } from "./kind.ts";
import { nothingChosen, repeatedOptions, whyNeedIsUnmet, whyNoOption } from "./options.ts";
import { hasOwnWords } from "./own-words.ts";

type Some = AskByKind["some"];

function wrongBounds({ of, least, most }: Some): Mistake[] {
  const beyondOptions = Object.entries({ least, most }).flatMap(([place, bound = 0]) =>
    bound > of.length
      ? [
          {
            place,
            reason: `${bound} is more than the ${of.length} options.`,
            allowed: `1 to ${of.length}`,
          },
        ]
      : [],
  );
  return least !== undefined && most !== undefined && least > most
    ? [
        ...beyondOptions,
        {
          place: "least",
          reason: `The least ${least} is above the most ${most}.`,
          allowed: `1 to ${most}`,
        },
      ]
    : beyondOptions;
}

const whyWrongCount = (
  { of, least = 1, most = of.length }: Some,
  count: number,
): Fault | undefined =>
  count >= least && count <= most
    ? undefined
    : { reason: `The number of chosen options is ${count}.`, allowed: `${least} to ${most}` };

function mistakesInSuggestion(ask: Some, answer: readonly string[]): Mistake[] {
  const unknown = answer.flatMap((id, index) =>
    placed(`suggest.answer[${index}]`, whyNoOption(ask.of, id)),
  );
  const canCount = wrongBounds(ask).length === 0;
  return [
    ...unknown,
    ...placed("suggest.answer", canCount ? whyWrongCount(ask, answer.length) : undefined),
  ];
}

function whyNotChosenFrom({ of }: Some, answer: readonly string[]): Fault | undefined {
  const unknown = answer.find((id) => whyNoOption(of, id));
  if (unknown !== undefined) {
    return whyNoOption(of, unknown);
  }
  const [repeat] = repeatsIn(answer);
  return repeat && { reason: `The option "${repeat.id}" is chosen twice.` };
}

export const some: RequestKind<"some"> = {
  mistakes: (ask) => [
    ...repeatedOptions(ask.of),
    ...wrongBounds(ask),
    ...(ask.suggest ? mistakesInSuggestion(ask, ask.suggest.answer) : []),
  ],
  whyNotAnswered(ask, given) {
    const { answer = [] } = given;
    if (typeof answer !== "object") {
      return { reason: "The answer is no list of option ids." };
    }
    const ownWordsStandForAnOption = hasOwnWords(given);
    if (answer.length === 0) {
      return ownWordsStandForAnOption ? undefined : nothingChosen(ask.of);
    }
    const counted = ownWordsStandForAnOption ? { ...ask, least: 1 } : ask;
    return (
      whyNotChosenFrom(ask, answer) ??
      whyWrongCount(counted, answer.length) ??
      whyNeedIsUnmet(ask.of, answer, given)
    );
  },
};
