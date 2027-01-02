import { closeSync, existsSync, openSync, readFileSync, statSync } from "node:fs";
import { extname, parse } from "node:path";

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
const isPlayed = ({ file }: Show): boolean => ["film", "sound"].includes(kindOf(file));
const hasPage = ({ options }: Question): boolean => options.some(({ shows }) => shows.some(isPage));

/** What a contract cannot say: names that are given twice, moments and files that are not there. */
export function mistakesIn({ game, crop, isBlind, questions }: DesignRound): string[] {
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
    ...(crop ? [...filmsIn(questions)] : []).map(
      (file) =>
        `${file} is not a picture, so the crop of the round cuts nothing away from it: cut the film itself, and give the crop to each picture instead.`,
    ),
    ...twiceIn(questions, "as the id of a question"),
    ...questions.flatMap(mistakesInQuestion),
    ...(isBlind && game
      ? ["A blind round cannot have a game, because the running game shows which option it is."]
      : []),
    ...(isBlind ? questions.flatMap(whatIsNotBlindIn) : []),
  ];
}

function filmsIn(questions: readonly Question[]): Set<string> {
  const shows = questions.flatMap(({ options }) => options.flatMap((option) => option.shows));
  return new Set(shows.map(({ file }) => file).filter((file) => kindOf(file) === "film"));
}

function whatIsNotBlindIn({ id, options }: Question): string[] {
  return [
    ...(options.length < 2
      ? [`Question ${id} needs at least two options, because a blind round compares them.`]
      : []),
    ...options
      .filter(({ isToday }) => isToday)
      .map(
        (option) =>
          `Option ${option.id} of question ${id} is marked with isToday. A blind round cannot have that, because it shows which option it is.`,
      ),
    ...options.flatMap((option) => whatNamesItIn(option, id)),
  ];
}

const inWord = "[\\p{L}\\p{M}\\p{N}_]";
function hasWord(text: string, word: string): boolean {
  const own = word.trim().split(/\s+/).map(RegExp.escape).join("\\s+");
  return new RegExp(`(?<!${inWord})${own}(?!${inWord})`, "iu").test(text);
}
function whatNamesItIn({ id, name, shows }: Option, question: string): string[] {
  const pages = shows.filter((show) => isPage(show) && canBeRead(show.file));
  return pages.flatMap(({ file }) => {
    const text = readFileSync(file, "utf8");
    const words = new Map([parse(file).name, name].map((word) => [word.toLowerCase(), word]));
    return [...words.values()]
      .filter((word) => hasWord(text, word))
      .map(
        (word) =>
          `${file} contains “${word}”. In a blind round, that shows which option it is. Take it out of the page, or give the option or the file another name. The page is named in option ${id} of question ${question}.`,
      );
  });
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
    ...shows
      .filter((show) => show.crop && isPlayed(show))
      .map(
        ({ file }) =>
          `${file} is not a picture, so its crop ${where} cuts nothing away: cut the file itself, and take the crop out.`,
      ),
    ...shows
      .filter(({ file }) => existsSync(file) && !canBeRead(file))
      .map(({ file }) => `${file} cannot be read. It is named ${where}.`),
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

export function canBeRead(file: string): boolean {
  try {
    closeSync(openSync(file, "r"));
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function twiceIn(all: readonly { readonly id: string }[], where: string): string[] {
  const ids = all.map(({ id }) => id);
  const twice = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  return [...twice].map((id) => `“${id}” is there twice ${where}.`);
}
