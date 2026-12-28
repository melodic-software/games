import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { MultiViewAttempts } from "../../node/generated/multi-view-attempts.ts";
import type { MultiViewBrief } from "../../node/generated/multi-view-brief.ts";
import type { MultiViewSelection } from "../../node/generated/multi-view-selection.ts";
import {
  type Doors,
  type Maker,
  type MakerSettings,
  MissingHere,
} from "../../node/generation/provider.ts";
import {
  askMaker,
  headlineFor,
  modelFor,
  refuseBlind,
  refuseUnreadable,
} from "../../node/generation/request-image.ts";
import { beginAttempt, type MultiViewAttempt } from "../../node/multi-view/attempt-files.ts";
import { inTurns } from "../../node/multi-view/map-concurrently.ts";
import { openMirror } from "../../node/multi-view/mirror.ts";
import { planView, type ViewPlan } from "../../node/multi-view/view-plan.ts";

interface Given extends MakerSettings {
  readonly brief: MultiViewBrief;
  readonly subject: string;
  readonly views: readonly string[];
  readonly maker: Maker;
  readonly folder: string;
  readonly chosen?: MultiViewSelection;
  readonly pictures?: Readonly<Record<string, string>>;
  readonly add?: string;
  readonly because?: string;
  readonly mostTries: number;
  readonly atOnce: number;
  readonly patience: number;
}

export async function run(given: Given, doors: Doors): Promise<MultiViewAttempts> {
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

  async function askFor(plan: ViewPlan): Promise<MultiViewAttempt> {
    const { view, words, shape, pictures } = plan;
    const model = modelFor(maker, given);
    const attempt = await beginAttempt(folder, {
      ...{ subject, view, maker: maker.name, shape, words },
      ...(model ? { model } : {}),
      ...(given.because ? { because: given.because } : {}),
      pictures,
    });
    if (!(await attempt.reserve(mostTries))) {
      return attempt.refused(`${maker.name} has already used up its ${mostTries} attempts for it.`);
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
  return { format: "multi-view-attempts", version: 1, tries };
}
