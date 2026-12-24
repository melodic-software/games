import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import { Refusal } from "@melodic-software/local-server";

import type { PictureRanking } from "./generated/picture-ranking.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import type { PictureTally } from "./generated/picture-tally.ts";
import { type Answer, answerFrom, outcomeOf } from "./rank-page/answer.ts";
import type { ChangedSet, Opening, Reveal, RevealedSet, Saving } from "./rank-page/messages.ts";
import { word } from "./rank-page/words.ts";
import { openRankingFiles } from "./ranking-files.ts";
import { type Picture, refuseTooMany } from "./round-file.ts";
import { tallyOf } from "./tally.ts";

interface Given {
  readonly rounds: readonly PictureRound[];
  readonly rankings: string;
  readonly by: string;
}
type DealtPicture = Picture & { readonly id: string };
type DealtSet = { readonly round: PictureRound; readonly pictures: readonly DealtPicture[] };

const afterAllPlaces = 1000;

function dealAtRandom(round: PictureRound): DealtSet {
  const pictures = round.pictures.map((picture) => ({ ...picture, id: randomUUID() }));
  for (let last = pictures.length - 1; last > 0; last -= 1) {
    pictures.push(...pictures.splice(randomInt(last + 1), 1));
  }
  return { round, pictures };
}

function checkRounds(rounds: readonly PictureRound[]): void {
  if (rounds.length === 0) {
    throw new Error("None of these rounds has a picture.");
  }
  for (const { name, pictures } of rounds) {
    refuseTooMany(name, pictures.length);
  }
  const names = rounds.map(({ name }) => name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) {
    throw new Error(`Two rounds are called ${twice}, so they would share one file. Leave one out.`);
  }
  const lost = rounds.flatMap(({ pictures }) => pictures).find(({ file }) => !existsSync(file));
  if (lost) {
    throw new Error(`There is no picture ${lost.file}.`);
  }
}

export function openRankingTable({ rounds, rankings, by }: Given) {
  const filled = rounds.filter(({ pictures }) => pictures.length > 0);
  checkRounds(filled);
  const sets = filled.map(dealAtRandom);
  const files = openRankingFiles(rankings, by);
  const pictureById = new Map(
    sets.flatMap(({ pictures }) => pictures.map((picture) => [picture.id, picture])),
  );
  const newest = { visit: "", turn: 0 };

  const readSaved = ({ round }: DealtSet): PictureRanking | undefined => files.read(round.name);

  function answerOf({ round, pictures }: DealtSet, saved: PictureRanking | undefined): Answer {
    if (!saved) {
      return { presses: [], ending: null };
    }
    const idOf = (file: string): string => {
      const picture = pictures.find((one) => one.file === file);
      if (!picture) {
        throw new Error(
          `The saved ranking of ${round.name} names ${file}, which is not in that round. Choose another folder for the rankings.`,
        );
      }
      return picture.id;
    };
    return answerFrom({
      state: saved.state,
      ranked: saved.ranked.map(({ file, favorite }) => ({ picture: idOf(file), favorite })),
      refused: saved.refused.map(({ file }) => idOf(file)),
    });
  }
  for (const set of sets) {
    answerOf(set, readSaved(set));
  }

  function rankingFrom({ set, answer, at }: ChangedSet): PictureRanking {
    const { round, pictures } = sets[set] ?? { pictures: [] };
    const ids = pictures.map(({ id }) => id);
    const pressed = answer.presses.map(({ picture }) => picture);
    const isSound =
      new Set(pressed).size === pressed.length && pressed.every((id) => ids.includes(id));
    if (!round || !isSound) {
      throw new Refusal(word("refusal.strangePicture"));
    }
    const { state, ranked, refused } = outcomeOf(ids, answer);
    const nameOf = (id: string) => {
      const { maker = "", file = "" } = pictureById.get(id) ?? {};
      return { maker, file };
    };
    return {
      format: "picture-ranking",
      version: 2,
      round: round.name,
      kind: round.brief.kind,
      by,
      at: new Date(at).toISOString(),
      state,
      ranked: ranked.map(({ picture, favorite }) => ({ ...nameOf(picture), favorite })),
      refused: refused.map(nameOf),
    };
  }

  function revealSet(
    { round, pictures }: DealtSet,
    saved: PictureRanking | undefined,
  ): RevealedSet {
    const ranked = saved?.ranked ?? [];
    return {
      name: round.name,
      state: saved?.state ?? "begun",
      pictures: pictures
        .map(({ id, maker, file }) => {
          const index = ranked.findIndex((one) => one.file === file);
          return { id, maker, place: index + 1, favorite: ranked[index]?.favorite ?? false };
        })
        .sort((a, b) => (a.place || afterAllPlaces) - (b.place || afterAllPlaces)),
    };
  }

  const tally = (): PictureTally =>
    tallyOf(
      filled.flatMap(({ name }) => files.read(name) ?? []),
      by,
    );

  return {
    visit(): Opening {
      Object.assign(newest, { visit: randomUUID(), turn: 0 });
      return {
        visit: newest.visit,
        sets: sets.map((set) => {
          const saved = readSaved(set);
          return {
            pictures: set.pictures.map(({ id, width, height }) => ({ id, shape: width / height })),
            answer: answerOf(set, saved),
            at: Date.parse(saved?.at ?? "") || 0,
          };
        }),
      };
    },
    pictureOf: (id: string): string | undefined => pictureById.get(id)?.file,
    save({ visit, turn, changed }: Saving): void {
      if (visit !== newest.visit) {
        throw new Refusal(word("refusal.olderPage"));
      }
      if (turn <= newest.turn) {
        return;
      }
      for (const ranking of changed.map(rankingFrom)) {
        if (ranking.state === "begun" && ranking.ranked.length === 0) {
          files.remove(ranking.round);
        } else {
          files.write(ranking);
        }
      }
      newest.turn = turn;
    },
    tally,
    reveal(): Reveal {
      const saved = sets.map(readSaved);
      const revealed = sets.map((set, index) => revealSet(set, saved[index]));
      if (revealed.some(({ state }) => state === "begun")) {
        throw new Refusal(word("refusal.notAnswered"));
      }
      return {
        sets: revealed,
        makers: tallyOf(
          saved.flatMap((one) => one ?? []),
          by,
        ).makers,
      };
    },
  };
}
