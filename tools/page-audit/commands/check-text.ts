import { join } from "node:path";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import { testLanguage, wordPattern } from "@melodic-software/localization";

import type { CheckedText } from "../node/generated/checked-text.ts";
import { nameOf, type OpenPage, type Visit } from "../node/page-visit.ts";
import { savesPictures } from "../node/steps.ts";
import { findTextFaults } from "../node/text-faults.ts";
import { type GivenVisits, prepareRequest, visitAll } from "../node/visit-all.ts";
import { comeToRest } from "../node/wait-for-animations.ts";
import { withBrowsers } from "../node/with-browsers.ts";
import { writePicture } from "../node/write-screenshot.ts";

export interface Given extends GivenVisits {
  readonly size: string;
  readonly variants: string;
  readonly folder?: string;
  /** The adapter that the setting names. */
  readonly browser: BrowserAdapter;
}
type Fault = CheckedText["faults"][number];
interface CheckedVisit extends Visit {
  readonly faults: Fault[];
  readonly pictures: string[];
}

const mostOpenPages = 4;

/** Every combination, so letters=a,b&language=c,d gives four. */
export function combinationsOf(variants: string): Visit["variant"][] {
  let all: Visit["variant"][] = [[]];
  for (const [name, values] of new URLSearchParams(variants)) {
    all = all.flatMap((before) =>
      values.split(",").map((value) => [...before, [name, value] as const]),
    );
  }
  return all;
}

function fileNameOf(visit: Visit, visits: readonly Visit[]): string {
  const plain = (one: Visit) => nameOf(one).replaceAll(/[^\p{L}\p{M}\p{N}_.-]/gu, "-");
  const own = plain(visit);
  const earlier = visits.slice(0, visits.indexOf(visit)).filter((one) => plain(one) === own);
  return earlier.length === 0 ? own : `${own}~${earlier.length + 1}`;
}

function mergeRepeated(found: readonly Fault[]): Fault[] {
  const known = new Map<string, Fault>();
  for (const fault of found) {
    const key = [fault.kind, fault.where, fault.other, fault.text].join("\n");
    const before = known.get(key);
    known.set(key, {
      ...fault,
      pixels: Math.max(fault.pixels, before?.pixels ?? 0),
      seen: [...new Set([...(before?.seen ?? []), ...fault.seen])],
    });
  }
  return [...known.values()].toSorted((one, other) => other.seen.length - one.seen.length);
}

export async function run(given: Given): Promise<CheckedText> {
  const { size, variants, folder, browser, ...asked } = given;
  const startedAt = Date.now();
  const request = await prepareRequest(asked);
  const visits = [...new Set(size.split(","))].flatMap((one) =>
    combinationsOf(variants).map(
      (variant): CheckedVisit => ({ size: one, variant, faults: [], pictures: [] }),
    ),
  );

  let moments = 0;
  async function checkMoments(
    { page, name, performSteps }: OpenPage,
    visit: CheckedVisit,
  ): Promise<void> {
    const { faults, pictures } = visit;
    const check = async (moment: string): Promise<void> => {
      await comeToRest(page);
      const found = await page.evaluate(findTextFaults, { testLanguage, wordPattern });
      const seen = `${moment} ${name}`;
      moments += 1;
      faults.push(...found.map((fault) => ({ ...fault, seen: [seen] })));
      if (folder !== undefined && found.length > 0) {
        const file = join(folder, `${moment}-${fileNameOf(visit, visits)}.png`);
        writePicture(file, await page.screenshot(), startedAt);
        pictures.push(file);
      }
    };
    await performSteps(check);
    if (!savesPictures(request.steps)) {
      await check("open");
    }
  }

  return withBrowsers(browser, async (browsers): Promise<CheckedText> => {
    const errors = await visitAll(visits, {
      request,
      browsers,
      mostOpenPages,
      look: checkMoments,
    });
    return {
      format: "checked-text",
      version: 1,
      url: request.url,
      browser: browser.name,
      moments,
      faults: mergeRepeated(visits.flatMap(({ faults }) => faults)),
      pictures: visits.flatMap(({ pictures }) => pictures),
      errors,
      warnings: [],
    };
  });
}
