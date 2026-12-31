import { linesOf, slack } from "./text-boxes.ts";
import {
  type AnalyzedText,
  type CoverProbe,
  faultOf,
  type OcclusionOutcome,
  type OcclusionProbes,
  type OverlapProbe,
  type PastKeyProbe,
  planCovers,
  planOverlaps,
  planPastKeys,
  resolveCover,
  resolvePastKey,
} from "./text-fault-probes.ts";
import {
  cutPixels,
  fieldCutPixels,
  hasWordsOutsideBrackets,
  isLonelyLine,
  isOnlySpoken,
  isTornWithoutDash,
  type MeasuredPage,
  spillPixels,
  type TextFault,
  type Translation,
} from "./text-fault-rules.ts";

export function prepareTextAudit(page: MeasuredPage) {
  const analyzed: AnalyzedText[] = page.texts.map((measured) => ({
    measured,
    lines: linesOf(measured.words.flatMap(({ boxes }) => boxes)),
    tornWithoutDash: measured.words.filter(isTornWithoutDash).map(({ word }) => word),
  }));
  const seen = analyzed.filter(
    ({ measured, lines }) => !isOnlySpoken(measured.hidingBoxes, lines, page.windowBox),
  );
  const pastKeyProbes: PastKeyProbe[] = [];
  const coverProbes: CoverProbe[] = [];
  const overlapProbes: OverlapProbe[] = [];
  const pastKeys = planPastKeys(seen, pastKeyProbes);
  const covers = planCovers(seen, page.windowBox, coverProbes);
  const overlaps = planOverlaps(seen, page.windowBox, overlapProbes);

  const probes: OcclusionProbes = {
    pastKey: pastKeyProbes,
    cover: coverProbes,
    overlap: overlapProbes,
  };

  function faultsForItem(item: AnalyzedText, occlusion: OcclusionOutcome | undefined): TextFault[] {
    const faults: TextFault[] = [];
    const { where, text, hidingBoxes, edgeBoxes } = item.measured;
    const cut = cutPixels(item.lines, hidingBoxes, page.windowBox, page.windowRollsDown);
    if (cut > slack) {
      faults.push(faultOf("cut", { where, text, pixels: cut }));
    }
    const spill = spillPixels(item.lines, edgeBoxes);
    if (spill !== undefined) {
      faults.push(faultOf("spill", { where, text, pixels: spill }));
    }
    const pastKeyFault = resolvePastKey(pastKeys.get(item) ?? [], occlusion);
    if (pastKeyFault) {
      faults.push(pastKeyFault);
    }
    if (isLonelyLine(text, item.lines)) {
      faults.push(faultOf("lonely-word", { where, text }));
    }
    const coverFault = resolveCover(covers.get(item) ?? [], occlusion);
    if (coverFault) {
      faults.push(coverFault);
    }
    for (const word of item.tornWithoutDash) {
      faults.push(faultOf("split-word", { where, text: word }));
    }
    return faults;
  }

  const collectSeenFaults = (occlusion: OcclusionOutcome | undefined): TextFault[] =>
    seen.flatMap((item) => faultsForItem(item, occlusion));

  function collectLooseFaults(translation: Translation): TextFault[] {
    if (page.lang !== translation.testLanguage) {
      return [];
    }
    const faults: TextFault[] = [];
    for (const { measured } of analyzed) {
      if (hasWordsOutsideBrackets(measured.toTranslate, translation.wordPattern)) {
        faults.push(faultOf("loose-word", { where: measured.where, text: measured.text }));
      }
    }
    for (const item of page.spoken) {
      if (hasWordsOutsideBrackets(item.text, translation.wordPattern)) {
        faults.push(
          faultOf("loose-word", { where: item.where, text: `${item.attribute}: ${item.text}` }),
        );
      }
    }
    return faults;
  }

  function finish(translation: Translation, occlusion?: OcclusionOutcome): TextFault[] {
    const faults = collectSeenFaults(occlusion);
    for (const entry of overlaps) {
      const isHidden =
        entry.probeIndex !== undefined && (occlusion?.overlap[entry.probeIndex] ?? false);
      if (!isHidden) {
        faults.push(
          faultOf("overlap", {
            where: entry.one.measured.where,
            text: `${entry.one.measured.text} / ${entry.other.measured.text}`,
            other: entry.other.measured.where,
            pixels: entry.pixels,
          }),
        );
      }
    }
    for (const field of page.fields) {
      const off = fieldCutPixels(field);
      if (off > slack) {
        faults.push(faultOf("cut", { where: field.where, text: field.text, pixels: off }));
      }
    }
    faults.push(...collectLooseFaults(translation));
    return faults;
  }

  return { probes, finish };
}

export const classifyTextFaults = (
  page: MeasuredPage,
  translation: Translation,
  occlusion?: OcclusionOutcome,
): TextFault[] => prepareTextAudit(page).finish(translation, occlusion);
