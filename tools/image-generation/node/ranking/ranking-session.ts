import { randomUUID } from "node:crypto";

import { Refusal } from "@melodic-software/local-web-server";

import { type Answer, answerFrom, outcomeOf } from "../../browser/ranking/answer.ts";
import type {
  ChangedSet,
  Opening,
  Reveal,
  RevealedSet,
  Saving,
} from "../../browser/ranking/messages.ts";
import { word } from "../../browser/ranking/strings.ts";
import type { Picture } from "../candidates/round-file.ts";
import { roundsToShow } from "../candidates/shown-rounds.ts";
import type { PictureRanking } from "../generated/image-ranking.ts";
import type { PictureTally } from "../generated/image-ranking-tally.ts";
import type { PictureRound } from "../generated/image-round.ts";
import { inRandomOrder } from "../random-order.ts";
import { openRankingFiles } from "./ranking-files.ts";
import { tallyOf } from "./tally.ts";

interface Given {
  readonly rounds: readonly PictureRound[];
  readonly rankings: string;
  readonly by: string;
}
type DealtPicture = Picture & { readonly id: string };
type DealtSet = { readonly round: PictureRound; readonly pictures: readonly DealtPicture[] };

const afterAllPlaces = 1000;

const dealAtRandom = (round: PictureRound): DealtSet => ({
  round,
  pictures: inRandomOrder(round.pictures).map((picture) => ({ ...picture, id: randomUUID() })),
});

export function openRankingTable({ rounds, rankings, by }: Given) {
  const filled = roundsToShow(rounds);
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
