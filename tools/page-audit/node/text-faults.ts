import type { Page } from "playwright-core";

import { prepareTextAudit } from "../core/text-fault-audit.ts";
import type { TextFault as CoreTextFault, Translation } from "../core/text-fault-rules.ts";
import type { CheckedText } from "./generated/checked-text.ts";
import { measurePageFields } from "./measure-page-fields.ts";
import { measurePageText } from "./measure-page-text.ts";
import { probeTextHiders } from "./probe-text-hiders.ts";

type FaultKind = CheckedText["faults"][number]["kind"];

export interface TextFault extends CoreTextFault {
  readonly kind: FaultKind;
}

/**
 * Looks at every word that can be seen now, also inside components. It measures boxes in the page and
 * classifies faults from those measurements, so it needs no graphics card.
 */
export async function findTextFaults(page: Page, translation: Translation): Promise<TextFault[]> {
  const [textSnapshot, fieldSnapshot] = await Promise.all([
    page.evaluate(measurePageText),
    page.evaluate(measurePageFields, translation.testLanguage),
  ]);
  const { probes, finish } = prepareTextAudit({ ...textSnapshot, ...fieldSnapshot });
  const hasProbes =
    probes.pastKey.length > 0 || probes.cover.length > 0 || probes.overlap.length > 0;
  const occlusion = hasProbes ? await page.evaluate(probeTextHiders, probes) : undefined;
  return finish(translation, occlusion);
}
