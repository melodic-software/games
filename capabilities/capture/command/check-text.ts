import { join } from "node:path";

import type { BrowserAdapter } from "./browser-adapter.ts";
import type { CheckedText } from "./generated/checked-text.ts";
import { nameOf, type OpenPage, type Visit } from "./page-visit.ts";
import { savesPictures } from "./steps.ts";
import { findTextFaults } from "./text-faults.ts";
import { type GivenVisits, prepareRequest, visitAll } from "./visit-all.ts";
import { withBrowsers } from "./with-browsers.ts";
import { writePicture } from "./write-picture.ts";

export interface Given extends GivenVisits {
  readonly size: string;
  readonly variants: string;
  readonly folder?: string;
  /** The file in ./browsers/ that the setting names. */
  readonly browser: BrowserAdapter;
}
type Fault = CheckedText["faults"][number];
interface CheckedVisit extends Visit {
  readonly faults: Fault[];
  readonly pictures: string[];
  readonly moments: string[];
}

const mostOpenPages = 4;
const comesToRestMilliseconds = 350;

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
      (variant): CheckedVisit => ({ size: one, variant, faults: [], pictures: [], moments: [] }),
    ),
  );

  async function checkMoments(
    { page, name, performSteps }: OpenPage,
    visit: CheckedVisit,
  ): Promise<void> {
    const { faults, pictures, moments } = visit;
    const check = async (moment: string): Promise<void> => {
      await page.waitForTimeout(comesToRestMilliseconds);
      const found = await page.evaluate(findTextFaults);
      const seen = `${moment} ${name}`;
      moments.push(seen);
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
      moments: visits.flatMap(({ moments }) => moments).length,
      faults: mergeRepeated(visits.flatMap(({ faults }) => faults)),
      pictures: visits.flatMap(({ pictures }) => pictures),
      errors,
      warnings: [],
    };
  });
}
