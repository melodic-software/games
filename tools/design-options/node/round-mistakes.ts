import { existsSync } from "node:fs";
import { extname } from "node:path";

import type { DesignRound, Option, Question, Show } from "../core/generated/design-round.ts";
import type { PlannedShow } from "../core/plan.ts";

const portWord = "{port}";

const kinds: Readonly<Record<string, PlannedShow["kind"]>> = {
  ".html": "page",
  ".mp4": "film",
  ".webm": "film",
  ".flac": "sound",
  ".mp3": "sound",
  ".ogg": "sound",
  ".wav": "sound",
};
export const kindOf = (file: string): PlannedShow["kind"] =>
  kinds[extname(file).toLowerCase()] ?? "picture";
const isPage = ({ file }: Show): boolean => kindOf(file) === "page";
const hasPage = ({ options }: Question): boolean => options.some(({ shows }) => shows.some(isPage));

/** What a contract cannot say: names that are given twice, moments and files that are not there. */
export function mistakesIn({ game, crop, questions }: DesignRound): string[] {
  return [
    ...(game && game.address.includes(portWord) !== (game.serve !== undefined)
      ? [`The address of the game has ${portWord} exactly when serve names a command that gets it.`]
      : []),
    ...(game && questions.some(hasPage)
      ? ["A round with a game cannot show a page. Ask about the pages in a round of their own."]
      : []),
    ...(crop && questions.some(hasPage)
      ? ["A page is always shown whole, so this round cannot have a crop. Give it to each picture."]
      : []),
    ...twiceIn(questions, "as the id of a question"),
    ...questions.flatMap(mistakesInQuestion),
  ];
}

function mistakesInQuestion(question: Question): string[] {
  const { id, options } = question;
  const hasTwoToday = options.filter(({ isToday }) => isToday).length > 1;
  return [
    ...twiceIn(options, `as the id of an option in question ${id}`),
    ...(question.closeUp && hasPage(question)
      ? [`A page has no close-up, so question ${id} cannot have one. A page can be enlarged.`]
      : []),
    ...(hasTwoToday ? [`Only one option of question ${id} can be how it is today.`] : []),
    ...options.flatMap((option) => mistakesInOption(question, option)),
  ];
}

function mistakesInOption({ id, moments }: Question, option: Option): string[] {
  const where = `in option ${option.id} of question ${id}`;
  const known: readonly string[] = moments?.map((moment) => moment.id) ?? [];
  const isUnknown = (moment: string | undefined): boolean =>
    moment !== undefined && !known.includes(moment);
  const { shows, aboutAt = {} } = option;
  return [
    ...shows
      .filter(({ moment }) => isUnknown(moment))
      .map(
        ({ moment }) => `The question has no moment “${moment}”, but a picture ${where} names it.`,
      ),
    ...shows
      .filter(({ file }) => !existsSync(file))
      .map(({ file }) => `${file} is not there. It is named ${where}.`),
    ...shows
      .filter((show) => show.crop && isPage(show))
      .map(({ file }) => `A page is always shown whole, so ${file} cannot have a crop ${where}.`),
    ...Object.keys(aboutAt)
      .filter(isUnknown)
      .map((moment) => `The question has no moment “${moment}”, but words ${where} name it.`),
    ...(known.length > 0 ? known : [undefined]).flatMap((moment) => {
      const seen = shows.filter((show) => show.moment === undefined || show.moment === moment);
      return seen.length > 0
        ? twiceIn(
            seen.map(({ name }) => ({ id: name })),
            where,
          )
        : [`Nothing is seen at the moment “${moment}” ${where}.`];
    }),
  ];
}

function twiceIn(all: readonly { readonly id: string }[], where: string): string[] {
  const ids = all.map(({ id }) => id);
  const twice = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  return [...twice].map((id) => `“${id}” is there twice ${where}.`);
}
