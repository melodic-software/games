import { readFile } from "node:fs/promises";
import { relative } from "node:path";

import type { PictureCopies, Size } from "@melodic-software/image-resizing";

import type { DesignRound, Option, Question, Show } from "../core/generated/design-round.ts";
import {
  type Piece,
  type Plan,
  type PlannedOption,
  type PlannedQuestion,
  type PlannedShow,
  showsAddress,
} from "../core/plan.ts";
import words from "./design-options.en.json" with { type: "json" };
import { outsideAddressesIn } from "./outside-addresses.ts";
import { kindOf, mistakesIn } from "./round-mistakes.ts";

interface Given {
  readonly by: string;
  readonly folder: string;
  readonly isPractice: boolean;
  readonly copies: PictureCopies;
}
/** The file behind one show, for the program only. */
export interface ShowFile {
  readonly file: string;
  readonly kind: PlannedShow["kind"];
  /** Known for pictures only, and not without the program that makes copies. */
  readonly size?: Size;
  readonly piece: Piece;
  readonly closeUp?: Piece;
}

const whole: Piece = { left: 0, top: 0, width: 1, height: 1 };
const usualShape = 16 / 9;
const mostNamed = 3;

async function tellOfOutside(file: string): Promise<void> {
  const addresses = outsideAddressesIn(await readFile(file, "utf8"));
  if (addresses.length > 0) {
    const named = addresses.slice(0, mostNamed).join(", ");
    const more = addresses.length - mostNamed;
    console.error(
      (more > 0 ? words.manyOutside : words.outside)
        .replace("{file}", () => file)
        .replace("{addresses}", () => named)
        .replace("{more}", String(more)),
    );
  }
}

/** The round as the page gets it, with an address for every picture. */
export async function planOf(round: DesignRound, { by, folder, isPractice, copies }: Given) {
  const mistakes = mistakesIn(round);
  if (mistakes.length > 0) {
    const all = `This round cannot be shown yet.\n${mistakes.join("\n")}`;
    throw Object.assign(new Error(all), { exitCode: 2 });
  }
  const canMake = await copies.canMake();
  if (!canMake) {
    console.error("ImageMagick is not here, so every picture is shown whole and in one size.");
  }
  const files: ShowFile[] = [];

  async function planShow(show: Show, closeUp?: Piece): Promise<PlannedShow> {
    const { name, file, moment, isLive = false, hasSound = false } = show;
    const kind = kindOf(file);
    const number = files.push({ file, kind, piece: whole }) - 1;
    if (kind === "page") {
      await tellOfOutside(file);
    }
    const size = kind === "picture" && canMake ? await copies.sizeOf(file) : undefined;
    const piece = size ? (show.crop ?? round.crop ?? whole) : whole;
    files[number] = { file, kind, piece, ...(size && { size }), ...(closeUp && { closeUp }) };
    return {
      name,
      kind,
      file: relative(folder, file),
      address: `${showsAddress}${number}`,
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
  return { plan, shows: files };
}
