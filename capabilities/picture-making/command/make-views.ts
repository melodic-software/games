import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { ChosenViews } from "./generated/chosen-views.ts";
import type { ViewTries } from "./generated/view-tries.ts";
import type { ViewsBrief } from "./generated/views-brief.ts";
import { inTurns } from "./in-turns.ts";
import { type Doors, type Maker, type MakerSettings, MissingHere } from "./maker.ts";
import { openMirror } from "./mirror.ts";
import { askMaker, headlineFor, modelFor, refuseBlind, refuseUnreadable } from "./one-ask.ts";
import { beginTry, triesOf, type ViewTry } from "./try-files.ts";
import { planView, type ViewPlan } from "./view-plan.ts";

interface Given extends MakerSettings {
  readonly brief: ViewsBrief;
  readonly subject: string;
  readonly views: readonly string[];
  readonly maker: Maker;
  readonly folder: string;
  readonly chosen?: ChosenViews;
  readonly pictures?: Readonly<Record<string, string>>;
  readonly add?: string;
  readonly because?: string;
  readonly mostTries: number;
  readonly atOnce: number;
  readonly patience: number;
}

export async function run(given: Given, doors: Doors): Promise<ViewTries> {
  const { subject, maker, mostTries, atOnce, patience } = given;
  const plans = given.views.map((view) => planView(view, given));
  for (const { pictures } of plans) {
    refuseBlind(maker, pictures.length);
  }
  const shown = plans.flatMap(({ pictures }) => pictures);
  await refuseUnreadable([...new Set(shown.map(({ file }) => file))]);
  await using mirror = await openMirror();
  for (const { file, mirrored } of shown) {
    if (mirrored) {
      await mirror.copyOf(file);
    }
  }
  const folder = join(given.folder, subject, maker.name);
  await mkdir(folder, { recursive: true });
  const errors: Error[] = [];

  async function askFor(plan: ViewPlan): Promise<ViewTry> {
    const { view, words, shape, pictures } = plan;
    const model = modelFor(maker, given);
    const attempt = await beginTry(folder, {
      ...{ subject, view, maker: maker.name, shape, words },
      ...(model ? { model } : {}),
      ...(given.because ? { because: given.because } : {}),
      pictures,
    });
    if ((await triesOf(folder, view)).length >= mostTries) {
      return attempt.refused(`${maker.name} has already made ${mostTries} pictures of it.`);
    }
    try {
      const references = await Promise.all(
        pictures.map(({ file, mirrored }) => (mirrored ? mirror.copyOf(file) : file)),
      );
      const ask = { maker, words, shape, references, settings: given, patience };
      const answer = await askMaker({ ...ask, claimPlace: attempt.claimPlace }, doors);
      const kept = await attempt.made(answer.picture, answer.weekLeft);
      console.error(`${view}: ${answer.picture.file}, ${answer.picture.seconds} s`);
      return kept;
    } catch (thrown) {
      const error = thrown as Error;
      errors.push(error);
      console.error(`\n${view}: ${headlineFor(maker.name, error)} ${error.message}\n`);
      return attempt.failed(error);
    }
  }

  const names = given.views.join(", ");
  console.error(`Asking ${maker.name} for ${subject}: ${names}. This takes a few minutes.`);
  const tries = await inTurns(plans, { atOnce, carryOut: askFor });
  const isAllMissing = errors.length > 0 && errors.every((error) => error instanceof MissingHere);
  if (isAllMissing && !tries.some(({ made }) => made)) {
    const reasons = tries.map(({ view, why }) => `${view}: ${why}`).join("\n");
    throw new MissingHere(`No view got a picture.\n${reasons}`);
  }
  return { format: "view-tries", version: 1, tries };
}
