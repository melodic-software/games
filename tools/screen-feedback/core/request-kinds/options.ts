import { type Fault, faultWithNames, type Mistake } from "../mistake.ts";
import { repeatsIn } from "../repeats.ts";
import type { Given, QuestionByKind } from "./kind.ts";
import { hasOwnWords } from "./own-words.ts";

type Options = readonly QuestionByKind["single-select" | "multi-select"]["options"][number][];

const idsOf = (options: Options): string[] => options.map(({ id }) => id);

export const repeatedOptions = (options: Options): Mistake[] =>
  repeatsIn(idsOf(options)).map(({ id, index }) => ({
    place: `options[${index}].id`,
    reason: `Another option of this question has the id "${id}".`,
  }));

export const whyNoOption = (options: Options, answer: unknown): Fault | undefined =>
  options.some(({ id }) => id === answer)
    ? undefined
    : faultWithNames(
        `${JSON.stringify(answer)} is not an option of this question.`,
        idsOf(options),
      );

export const nothingChosen = (options: Options): Fault =>
  faultWithNames("An option or own words are missing.", idsOf(options));

const isMet = {
  text: hasOwnWords,
  mark: ({ comments = [] }: Given): boolean => comments.length > 0,
};
const missing = { text: "text or a comment with text", mark: "a comment on the page" };

export const optionWithUnmetNeed = (
  options: Options,
  chosen: readonly string[],
  given: Given,
): Options[number] | undefined =>
  options.find(
    ({ id, needs }) => chosen.includes(id) && needs !== undefined && !isMet[needs](given),
  );

export function whyNeedIsUnmet(
  options: Options,
  chosen: readonly string[],
  given: Given,
): Fault | undefined {
  const unmet = optionWithUnmetNeed(options, chosen, given);
  return unmet?.needs && { reason: `The option "${unmet.id}" needs ${missing[unmet.needs]}.` };
}
