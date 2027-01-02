import { hash } from "node:crypto";
import { relative } from "node:path";

import type { PictureCopies, Size } from "@melodic-software/image-resizing";

import type { BlindOpening, BlindReceipt } from "../core/blind-round.ts";
import type { DesignRound, Option, Question, Show } from "../core/generated/design-round.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import {
  type Opening,
  type Piece,
  type Plan,
  type PlannedOption,
  type PlannedQuestion,
  type PlannedShow,
  showsAddress,
} from "../core/plan.ts";
import { kindOf, mistakesIn } from "./round-mistakes.ts";

interface Given {
  readonly by: string;
  readonly folder: string;
  readonly isPractice: boolean;
  readonly copies: PictureCopies;
}
/** The file behind one show, for the program only. */
export interface ShowFile extends Pick<PlannedShow, "kind" | "piece"> {
  readonly file: string;
  /** Known for pictures only, and not without the program that makes copies. */
  readonly size?: Size;
  readonly closeUp?: Piece;
}

export type ShowFiles = ReadonlyMap<string, ShowFile>;
export interface RoundGiven {
  readonly plan: Plan;
  readonly shows: ShowFiles;
  readonly folder: string;
  readonly file: string;
  readonly tell: (event: ToolEvent) => void;
}
/** A round that runs. What differs between one with names and a blind one is behind this. */
export interface OpenedRound {
  readonly isBlind: boolean;
  /** What can be fetched now, by its address. */
  readonly shows: ShowFiles;
  open(): Promise<Opening | BlindOpening>;
  save(sent: unknown): Promise<BlindReceipt>;
  /** Hears that the file of a show could not be sent. */
  notShown?(): void;
  /** Tells a page why it is over, as soon as it is. Undefined for a page of another round. */
  replaced?(page: string): Response | undefined;
  /** Tells a page how the files stand: once at the beginning, then after each change. */
  files?(): Response;
  close(): ToolEvent;
}

const whole: Piece = { left: 0, top: 0, width: 1, height: 1 };
const usualShape = 16 / 9;
const digest = (content: unknown): string => hash("sha256", JSON.stringify(content), "base64url");

/** Where a show is fetched. Another edition gets other addresses, and no show can guess that of its neighbor. */
export const addressOf = (edition: string, place: number | string): string =>
  `${showsAddress}${digest([edition, place])}`;

const noImageMagick =
  "A blind round with pictures needs ImageMagick 7, because only its copies hide what was cut away and what is written inside the files. Install it, so that the command magick runs.";
const noCopy =
  "cannot be copied, and a blind round shows only copies of pictures. The file may be damaged.";
const notYet = (mistakes: readonly string[]): Error =>
  Object.assign(new Error(`This round cannot be shown yet.\n${mistakes.join("\n")}`), {
    exitCode: 2,
  });

async function openSizes(copies: PictureCopies, isBlind = false) {
  const canMake = await copies.canMake();
  if (!(canMake || isBlind)) {
    console.error("ImageMagick is not here, so every picture is shown whole and in one size.");
  }
  return async (file: string): Promise<Size | undefined> => {
    const size = canMake ? await copies.sizeOf(file) : undefined;
    if (isBlind && !size) {
      throw notYet([canMake ? `${file} ${noCopy}` : noImageMagick]);
    }
    return size;
  };
}

/** The round as the page gets it, with an address for every picture. */
export async function planOf(round: DesignRound, { by, folder, isPractice, copies }: Given) {
  const mistakes = mistakesIn(round);
  if (mistakes.length > 0) {
    throw notYet(mistakes);
  }
  const sizeOf = await openSizes(copies, round.isBlind);
  const edition = digest(round);
  const shows = new Map<string, ShowFile>();
  let places = 0;

  async function planShow(show: Show, closeUp?: Piece): Promise<PlannedShow> {
    const { name, file, moment, isLive = false, hasSound = false } = show;
    const kind = kindOf(file);
    const address = addressOf(edition, places);
    places += 1;
    const size = kind === "picture" ? await sizeOf(file) : undefined;
    const piece = size ? (show.crop ?? round.crop ?? whole) : whole;
    shows.set(address, { file, kind, piece, ...(size && { size }), ...(closeUp && { closeUp }) });
    return {
      name,
      kind,
      file: relative(folder, file),
      address,
      widths: size ? copies.widthsUpTo(Math.round(size.width * piece.width)) : [],
      shape: size ? (size.width * piece.width) / (size.height * piece.height) : usualShape,
      piece,
      ...(moment !== undefined && { moment }),
      isLive,
      hasSound,
    };
  }
  const planOption = async (option: Option, closeUp?: Piece): Promise<PlannedOption> => ({
    id: option.id,
    name: option.name,
    about: option.about,
    ...(option.aboutAt && { aboutAt: option.aboutAt }),
    doubt: option.doubt ?? "",
    isToday: option.isToday ?? false,
    canBePlayed: round.game !== undefined && option.variant !== undefined,
    variant: option.variant ?? null,
    shows: await Promise.all(option.shows.map((show) => planShow(show, closeUp))),
  });
  const planQuestion = async (question: Question): Promise<PlannedQuestion> => {
    const { notes: _notes, moment = "", moments = [], options, ...asked } = question;
    return {
      ...asked,
      moment,
      moments,
      options: await Promise.all(options.map((option) => planOption(option, question.closeUp))),
    };
  };
  const { id, title, purpose, before = [], more = [], game } = round;
  const plan: Plan = {
    id,
    title,
    by,
    ...(purpose !== undefined && { purpose }),
    before,
    more,
    isPractice,
    ...(game && {
      game: {
        name: game.name,
        address: game.address,
        keys: game.keys ?? [],
        commands: game.commands ?? [],
      },
    }),
    questions: await Promise.all(round.questions.map(planQuestion)),
  };
  return { plan, edition, shows };
}
