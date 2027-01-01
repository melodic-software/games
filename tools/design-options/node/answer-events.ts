import { word } from "../browser/strings.ts";
import {
  type AnsweredOption,
  type DesignAnswer,
  isSaid,
  optionIn,
  type Place,
} from "../core/answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import { askedOptions, everyOption } from "../core/plan.ts";
import { countIn, type EventsGiven, lookEvent, openEventFrame } from "./event-frame.ts";

const mostLetters = 160;

export function quoted(words: string): string {
  const line = words.trim().replaceAll(/\s+/g, " ");
  return `“${line.length > mostLetters ? `${line.slice(0, mostLetters).trimEnd()} …` : line}”`;
}

function sentenceOf(option: AnsweredOption, before: AnsweredOption | undefined): string {
  const { name, verdict, words, keep, spots } = option;
  const told = [verdict ? `${name}: ${word(`verdict.${verdict}`)}.` : `${name}, no answer yet.`];
  if (words.trim() && words !== before?.words) {
    told.push(quoted(words));
  }
  if (keep.trim() && keep !== before?.keep) {
    told.push(`Keep: ${quoted(keep)}`);
  }
  for (const spot of spots.filter(isSaid)) {
    const old = before?.spots.find(({ id }) => id === spot.id);
    if (spot.words !== old?.words || spot.means !== old?.means) {
      const says = spot.words.trim() ? ` ${quoted(spot.words)}` : "";
      told.push(`Spot in ${quoted(spot.shows)}${spot.means ? `, ${spot.means}` : ""}:${says}`);
    }
  }
  return told.join(" ");
}

const said = ({ verdict, words, keep, spots }: AnsweredOption): string =>
  JSON.stringify([verdict, words.trim(), keep.trim(), spots.filter(isSaid)]);
const nothing = JSON.stringify([null, "", "", []]);

/** Tells what a person said, one line for each option. */
export function openEvents({ file, ...given }: EventsGiven) {
  const { plan } = given;
  const places = everyOption(plan).map(({ place }) => place);
  const asked = askedOptions(plan).map(({ place }) => place);
  const at = (answer: DesignAnswer | undefined, place: Place): AnsweredOption | undefined =>
    answer && optionIn(answer, place);

  const dataOf = (
    answer: DesignAnswer | undefined,
    about: Pick<DesignRoundEvent, "question" | "option" | "verdict"> = {},
  ): DesignRoundEvent => ({
    round: plan.id,
    ...about,
    answered: asked.filter((place) => at(answer, place)?.verdict).length,
    of: asked.length,
    isFinished: answer?.isFinished ?? false,
    file,
  });

  return openEventFrame({
    ...given,
    dataOf,
    eventsFor({ now, told }) {
      const aboutOption = (place: Place): ToolEvent[] => {
        const [before, option] = [at(told, place), at(now, place)];
        if (!option || said(option) === (before ? said(before) : nothing)) {
          return [];
        }
        const question = plan.questions.find(({ id }) => id === place.question)?.question;
        const round = dataOf(now, { ...place, verdict: option.verdict });
        const text = `${sentenceOf(option, before)} (${question} ${countIn(round)})`;
        return [lookEvent("answered", text, round)];
      };
      const round = dataOf(now);
      const events = places.flatMap(aboutOption);
      if (now.words.trim() && now.words !== told?.words) {
        events.push(lookEvent("answered", `About the whole round: ${quoted(now.words)}`, round));
      }
      if (now.isFinished && !told?.isFinished) {
        const text = `${plan.title} is finished, ${countIn(round)}. All of it: ${file}`;
        events.push(lookEvent("finished", text, round));
      }
      return events;
    },
    isToldAtOnce: ({ now, told }) =>
      now.isFinished !== told?.isFinished ||
      places.some((place) => at(now, place)?.verdict !== at(told, place)?.verdict),
  });
}
