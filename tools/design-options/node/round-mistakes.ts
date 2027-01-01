import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";

import type { DesignRound, Option, Question } from "../core/generated/design-round.ts";

const portWord = "{port}";

/** What a contract cannot say: names that are given twice, moments and files that are not there. */
export function mistakesIn({ game, isBlind, questions }: DesignRound): string[] {
  return [
    ...(game && game.address.includes(portWord) !== (game.serve !== undefined)
      ? [`The address of the game has ${portWord} exactly when serve names a command that gets it.`]
      : []),
    ...twiceIn(questions, "as the id of a question"),
    ...questions.flatMap(mistakesInQuestion),
    ...(isBlind && game
      ? ["A blind round cannot have a game, because the running game shows which option it is."]
      : []),
    ...(isBlind ? questions.flatMap(whatIsNotBlindIn) : []),
  ];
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
  ];
}

function mistakesInQuestion(question: Question): string[] {
  const { id, options } = question;
  const hasTwoToday = options.filter(({ isToday }) => isToday).length > 1;
  return [
    ...twiceIn(options, `as the id of an option in question ${id}`),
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

function canBeRead(file: string): boolean {
  if (!statSync(file).isFile()) {
    return false;
  }
  try {
    const opened = openSync(file, "r");
    try {
      readSync(opened, Buffer.alloc(1));
      return true;
    } finally {
      closeSync(opened);
    }
  } catch {
    return false;
  }
}

function twiceIn(all: readonly { readonly id: string }[], where: string): string[] {
  const ids = all.map(({ id }) => id);
  const twice = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  return [...twice].map((id) => `“${id}” is there twice ${where}.`);
}
