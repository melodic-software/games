import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { Refusal } from "@melodic-software/local-web-server";
import { inRandomOrder } from "@melodic-software/random-order";

import { nameOf } from "../../browser/ranking/strings.ts";
import {
  type Judged,
  type Judgment,
  type NamedRound,
  type RoundToJudge,
  type Subject,
  type Verdict,
  verdicts,
} from "../../browser/review/messages.ts";
import { word } from "../../browser/review/strings.ts";
import type { Picture } from "../candidates/round-file.ts";
import { roundsToShow } from "../candidates/shown-rounds.ts";
import type { ImagePick } from "../generated/image-pick.ts";
import type { ImagePickTally } from "../generated/image-pick-tally.ts";
import type { ImageRound } from "../generated/image-round.ts";
import { tallyPicks } from "./count-picks.ts";
import { openPickFiles } from "./pick-files.ts";

interface Given {
  readonly rounds: readonly ImageRound[];
  readonly picks: string;
  readonly by: string;
}
type DealtPicture = Picture & { readonly mark: string };
type DealtRound = { readonly round: ImageRound; readonly pictures: readonly DealtPicture[] };

const markLength = 16;

const markOf = (round: string, file: string): string =>
  createHash("sha256")
    .update(`${round}/${basename(file)}`)
    .update(readFileSync(file))
    .digest("hex")
    .slice(0, markLength);

const dealAtRandom = (round: ImageRound): DealtRound => ({
  round,
  pictures: inRandomOrder(round.pictures).map((picture) => ({
    ...picture,
    mark: markOf(round.name, picture.file),
  })),
});

const subjectOf = ({ name, brief }: ImageRound): Subject => ({
  kind: brief.kind,
  kindInWords: nameOf(brief.kind),
  subject: nameOf(brief.name),
  number: Number(name.slice(brief.name.length + 1)) || 1,
});

function judgedOf({ mark, file }: DealtPicture, pick: ImagePick | undefined): Judged {
  if (!pick) {
    return { mark, note: "" };
  }
  const place = pick.picked.findIndex((one) => one.file === file);
  if (place >= 0) {
    const verdict = place === 0 ? "best" : "usable";
    return { mark, verdict, note: pick.picked[place]?.keep ?? "" };
  }
  const why = pick.disliked?.find((one) => one.file === file)?.why;
  return { mark, verdict: "rejected", note: why ?? "" };
}

function pickFrom({ round, pictures }: DealtRound, judgment: Judgment, by: string): ImagePick {
  const judged = pictures.map(({ mark, generator, file }) => {
    const { verdict, note = "" } = judgment.pictures.find((one) => one.mark === mark) ?? {};
    return { generator, file, verdict, note: note.trim() };
  });
  const isWhole =
    judgment.pictures.length === pictures.length &&
    judged.every(({ verdict }) => verdict && verdicts.includes(verdict));
  if (!isWhole) {
    throw new Refusal(word("refusal.notAllJudged"));
  }
  const having = (wanted: Verdict) => judged.filter(({ verdict }) => verdict === wanted);
  const [best, usable, rejected] = [having("best"), having("usable"), having("rejected")];
  if (best.length > 1 || (best.length === 0 && usable.length > 0)) {
    throw new Refusal(word("refusal.oneBest"));
  }
  const disliked = rejected.flatMap(({ generator, file, note }) =>
    note ? [{ generator, file, why: note }] : [],
  );
  const remark = judgment.remark.trim();
  return {
    format: "image-pick",
    version: 2,
    round: round.name,
    kind: round.brief.kind,
    by,
    picked: [...best, ...usable].map(({ generator, file, note }) => ({
      generator,
      file,
      keep: note,
    })),
    passedOver: rejected.map(({ generator }) => generator),
    ...(disliked.length > 0 && { disliked }),
    ...(remark && { remark }),
  };
}

function refuseStrange({ round, pictures }: DealtRound, { picked }: ImagePick): void {
  const strange = picked.find(({ file }) => pictures.every((one) => one.file !== file));
  if (strange) {
    throw new Error(
      `The saved pick of ${round.name} names ${strange.file}, which is not in that round. Choose another folder for the picks.`,
    );
  }
}

/** The rounds that one person judges, and what was said about them so far. */
export function openPickingTable({ rounds, picks, by }: Given) {
  const dealt = roundsToShow(rounds).map(dealAtRandom);
  const files = openPickFiles(picks, by);
  const pictureByMark = new Map(
    dealt.flatMap(({ pictures }) => pictures.map((picture) => [picture.mark, picture])),
  );
  for (const one of dealt) {
    const pick = files.read(one.round.name);
    if (pick) {
      refuseStrange(one, pick);
    }
  }
  function savedPicks(): ImagePick[] {
    const saved = dealt.flatMap(({ round }) => files.read(round.name) ?? []);
    if (saved.length < dealt.length) {
      throw new Refusal(word("refusal.notAllPicked"));
    }
    return saved;
  }

  return {
    show: (): RoundToJudge[] =>
      dealt.map(({ round, pictures }) => {
        const pick = files.read(round.name);
        return {
          name: round.name,
          ...subjectOf(round),
          words: round.brief.words,
          missing: new Set(round.missing.map(({ generator }) => generator)).size,
          remark: pick?.remark ?? "",
          pictures: pictures.map((picture) => ({
            ...judgedOf(picture, pick),
            shape: picture.width / picture.height,
          })),
        };
      }),
    reveal(): NamedRound[] {
      const saved = savedPicks();
      return dealt.map(({ round, pictures }, index) => ({
        ...subjectOf(round),
        remark: saved[index]?.remark ?? "",
        pictures: pictures.map((picture) => {
          const { verdict = "rejected", ...judged } = judgedOf(picture, saved[index]);
          const shape = picture.width / picture.height;
          return { ...judged, verdict, shape, generator: nameOf(picture.generator) };
        }),
      }));
    },
    pictureOf: (mark: string): string | undefined => pictureByMark.get(mark)?.file,
    save(name: string, judgment: Judgment): void {
      const one = dealt.find(({ round }) => round.name === name);
      const isKnown =
        one &&
        judgment.pictures.every(({ mark }) =>
          one.pictures.some((picture) => picture.mark === mark),
        );
      if (!isKnown) {
        throw new Refusal(word("refusal.strangePicture"));
      }
      files.write(pickFrom(one, judgment, by));
    },
    pickTally: (): ImagePickTally => tallyPicks({ picks: savedPicks(), by }),
  };
}
