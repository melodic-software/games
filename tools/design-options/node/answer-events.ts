import { randomUUID } from "node:crypto";

import { word } from "../browser/strings.ts";
import {
  type AnsweredOption,
  isSaid,
  type LookAnswer,
  optionIn,
  type Place,
} from "../core/answer.ts";
import type { LookNews } from "../core/generated/design-round-event.ts";
import type { News } from "../core/generated/tool-event.ts";
import { askedOptions, everyOption, type Plan } from "../core/plan.ts";

interface Given {
  readonly plan: Plan;
  readonly file: string;
  readonly tell: (news: News) => void;
  readonly pauseMilliseconds?: number;
}

const usualPauseMilliseconds = 6000;
const mostLetters = 160;

function quoted(words: string): string {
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

/** Tells what a person said, one line for each option. A choice is told at once, words when they rest. */
export function openNews({ plan, file, tell, pauseMilliseconds = usualPauseMilliseconds }: Given) {
  let told: LookAnswer | undefined;
  let now: LookAnswer | undefined;
  let timer: NodeJS.Timeout | undefined;

  const places = everyOption(plan).map(({ place }) => place);
  const asked = askedOptions(plan).map(({ place }) => place);
  const at = (answer: LookAnswer | undefined, place: Place): AnsweredOption | undefined =>
    answer && optionIn(answer, place);

  function dataNow(about: Pick<LookNews, "question" | "option" | "verdict"> = {}): LookNews {
    return {
      round: plan.id,
      ...about,
      answered: asked.filter((place) => at(now, place)?.verdict).length,
      of: asked.length,
      isFinished: now?.isFinished ?? false,
      file,
    };
  }
  const newsOf = (
    what: "answered" | "finished" | "closed",
    text: string,
    data: LookNews,
  ): News => ({
    format: "news",
    version: 1,
    id: randomUUID(),
    name: `look.${what}`,
    at: Date.now(),
    from: "choose-look",
    text,
    data: { ...data },
  });
  const countIn = ({ answered, of }: LookNews): string => `${answered} of ${of} answered`;

  function tellOption(place: Place): void {
    const [before, option] = [at(told, place), at(now, place)];
    if (option && said(option) !== (before ? said(before) : nothing)) {
      const question = plan.questions.find(({ id }) => id === place.question)?.question;
      const data = dataNow({ ...place, verdict: option.verdict });
      const text = `${sentenceOf(option, before)} (${question} ${countIn(data)})`;
      tell(newsOf("answered", text, data));
    }
  }
  function tellChanges(): void {
    clearTimeout(timer);
    places.forEach(tellOption);
    const data = dataNow();
    if (now?.words.trim() && now.words !== told?.words) {
      tell(newsOf("answered", `About the whole round: ${quoted(now.words)}`, data));
    }
    if (now?.isFinished && !told?.isFinished) {
      const text = `${plan.title} is finished, ${countIn(data)}. All of it: ${file}`;
      tell(newsOf("finished", text, data));
    }
    told = now;
  }
  const hasNewChoice = (): boolean =>
    now?.isFinished !== told?.isFinished ||
    places.some((place) => at(now, place)?.verdict !== at(told, place)?.verdict);

  return {
    begin(answer: LookAnswer): void {
      if (now) {
        tellChanges();
      }
      told = answer;
      now = answer;
    },
    hear(answer: LookAnswer): void {
      now = answer;
      clearTimeout(timer);
      if (hasNewChoice()) {
        tellChanges();
      } else {
        timer = setTimeout(tellChanges, pauseMilliseconds);
      }
    },
    close(): News {
      if (now) {
        tellChanges();
      }
      const data = dataNow();
      const state = data.isFinished ? "finished" : "not finished";
      return newsOf("closed", `${plan.title} is closed, ${state}, ${countIn(data)}.`, data);
    },
  };
}
