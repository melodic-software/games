import { type Fault, type Mistake, placed } from "../mistake.ts";
import { repeatsIn } from "../repeats.ts";
import type { QuestionByKind, RequestKind } from "./kind.ts";
import { nothingChosen, repeatedOptions, whyNeedIsUnmet, whyNoOption } from "./options.ts";
import { hasOwnWords } from "./own-words.ts";

type MultiSelect = QuestionByKind["multi-select"];

function wrongBounds({ options, minItems, maxItems }: MultiSelect): Mistake[] {
  const beyondOptions = Object.entries({ minItems, maxItems }).flatMap(([place, bound = 0]) =>
    bound > options.length
      ? [
          {
            place,
            reason: `${bound} is more than the ${options.length} options.`,
            allowed: `1 to ${options.length}`,
          },
        ]
      : [],
  );
  return minItems !== undefined && maxItems !== undefined && minItems > maxItems
    ? [
        ...beyondOptions,
        {
          place: "minItems",
          reason: `minItems is ${minItems}, above maxItems, which is ${maxItems}.`,
          allowed: `1 to ${maxItems}`,
        },
      ]
    : beyondOptions;
}

const whyWrongCount = (
  { options, minItems = 1, maxItems = options.length }: MultiSelect,
  count: number,
): Fault | undefined =>
  count >= minItems && count <= maxItems
    ? undefined
    : {
        reason: `The number of chosen options is ${count}.`,
        allowed: `${minItems} to ${maxItems}`,
      };

function mistakesInSuggestion(question: MultiSelect, answer: readonly string[]): Mistake[] {
  const unknown = answer.flatMap((id, index) =>
    placed(`suggestion.answer[${index}]`, whyNoOption(question.options, id)),
  );
  const canCount = wrongBounds(question).length === 0;
  return [
    ...unknown,
    ...placed("suggestion.answer", canCount ? whyWrongCount(question, answer.length) : undefined),
  ];
}

function whyNotChosenFrom({ options }: MultiSelect, answer: readonly string[]): Fault | undefined {
  const unknown = answer.find((id) => whyNoOption(options, id));
  if (unknown !== undefined) {
    return whyNoOption(options, unknown);
  }
  const [repeat] = repeatsIn(answer);
  return repeat && { reason: `The option "${repeat.id}" is chosen twice.` };
}

export const multiSelect: RequestKind<"multi-select"> = {
  mistakes: (question) => [
    ...repeatedOptions(question.options),
    ...wrongBounds(question),
    ...(question.suggestion ? mistakesInSuggestion(question, question.suggestion.answer) : []),
  ],
  whyNotAnswered(question, given) {
    const { answer = [] } = given;
    if (typeof answer !== "object") {
      return { reason: "The answer is not a list of option ids." };
    }
    const ownWordsStandForAnOption = hasOwnWords(given);
    if (answer.length === 0) {
      return ownWordsStandForAnOption ? undefined : nothingChosen(question.options);
    }
    const counted = ownWordsStandForAnOption ? { ...question, minItems: 1 } : question;
    return (
      whyNotChosenFrom(question, answer) ??
      whyWrongCount(counted, answer.length) ??
      whyNeedIsUnmet(question.options, answer, given)
    );
  },
};
