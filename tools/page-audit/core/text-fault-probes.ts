import {
  type Box,
  type Line,
  least,
  middleOf,
  outOf,
  shared,
  sharesAcross,
  sharesDown,
  slack,
} from "./text-boxes.ts";
import {
  inView,
  type MeasuredText,
  overlapArea,
  type TextFault,
  type TextFaultKind,
} from "./text-fault-rules.ts";

export interface PastKeyProbe {
  readonly nodeId: number;
  readonly points: readonly (readonly [number, number])[];
}

export interface CoverProbe {
  readonly nodeId: number;
  readonly targetId: number;
  readonly rollerId: number | undefined;
  readonly points: readonly (readonly [number, number])[];
}

export interface OverlapProbe {
  readonly oneId: number;
  readonly otherId: number;
  readonly x: number;
  readonly y: number;
}

export interface OcclusionProbes {
  readonly pastKey: readonly PastKeyProbe[];
  readonly cover: readonly CoverProbe[];
  readonly overlap: readonly OverlapProbe[];
}

export interface CoverProbeOutcome {
  readonly foreignCount: number;
  readonly totalCount: number;
  readonly firstOther: string | undefined;
}

export interface OcclusionOutcome {
  readonly pastKey: readonly (readonly boolean[])[];
  readonly cover: readonly CoverProbeOutcome[];
  readonly overlap: readonly boolean[];
}

export interface AnalyzedText {
  readonly measured: MeasuredText;
  readonly lines: readonly Line[];
  readonly tornWithoutDash: readonly string[];
}

export interface PlannedPastKey {
  readonly text: AnalyzedText;
  readonly otherWhere: string;
  readonly lineAcross: readonly number[];
  readonly probeIndex: number;
}

export interface PlannedCover {
  readonly text: AnalyzedText;
  readonly pixels: number;
  readonly probeIndex: number;
}

export interface PlannedOverlap {
  readonly one: AnalyzedText;
  readonly other: AnalyzedText;
  readonly pixels: number;
  readonly probeIndex: number | undefined;
}

export const faultOf = (
  kind: TextFaultKind,
  {
    where,
    text,
    other,
    pixels = 0,
  }: { where: string; text: string; other?: string; pixels?: number },
): TextFault => ({
  kind,
  text: text.trim(),
  where,
  ...(other && { other }),
  pixels: Math.round(pixels),
});

export function planPastKeys(
  seen: readonly AnalyzedText[],
  probes: PastKeyProbe[],
): Map<AnalyzedText, PlannedPastKey[]> {
  const planned = new Map<AnalyzedText, PlannedPastKey[]>();
  for (const item of seen) {
    const entries: PlannedPastKey[] = [];
    for (const key of item.measured.keyBoxes) {
      const points: (readonly [number, number])[] = [];
      const lineAcross: number[] = [];
      for (const line of item.lines) {
        const both = shared(line, key.box);
        const across = outOf(line, key.box).across;
        if (least(both) > (line.bottom - line.top) / 2 && across > slack) {
          points.push(middleOf(both));
          lineAcross.push(across);
        }
      }
      if (points.length > 0) {
        const probeIndex = probes.length;
        probes.push({ nodeId: item.measured.nodeId, points });
        entries.push({ text: item, otherWhere: key.otherWhere, lineAcross, probeIndex });
      }
    }
    planned.set(item, entries);
  }
  return planned;
}

export function planCovers(
  seen: readonly AnalyzedText[],
  windowBox: Box,
  probes: CoverProbe[],
): Map<AnalyzedText, PlannedCover[]> {
  const planned = new Map<AnalyzedText, PlannedCover[]>();
  for (const item of seen) {
    const { nodeId, buttonId, buttonBox, rollerId, hidingBoxes } = item.measured;
    const boxes = buttonBox ? [...item.lines, buttonBox] : item.lines;
    const entries: PlannedCover[] = [];
    for (const box of boxes) {
      const visible = inView(box, hidingBoxes, windowBox);
      if (least(visible) <= 2 * slack) {
        continue;
      }
      const points = sharesAcross.flatMap((across) =>
        sharesDown.map((down): readonly [number, number] => [
          visible.left + (visible.right - visible.left) * across,
          visible.top + (visible.bottom - visible.top) * down,
        ]),
      );
      const probeIndex = probes.length;
      probes.push({ nodeId, targetId: buttonId ?? nodeId, rollerId, points });
      entries.push({ text: item, pixels: least(visible), probeIndex });
    }
    planned.set(item, entries);
  }
  return planned;
}

export function planOverlaps(
  seen: readonly AnalyzedText[],
  windowBox: Box,
  probes: OverlapProbe[],
): PlannedOverlap[] {
  const planned: PlannedOverlap[] = [];
  for (const [index, one] of seen.entries()) {
    for (const other of seen.slice(index + 1)) {
      const area = overlapArea(
        {
          lines: one.lines,
          hidingBoxes: one.measured.hidingBoxes,
          rollerId: one.measured.rollerId,
          isStuck: one.measured.isStuck,
        },
        {
          lines: other.lines,
          hidingBoxes: other.measured.hidingBoxes,
          rollerId: other.measured.rollerId,
          isStuck: other.measured.isStuck,
        },
      );
      if (!area) {
        continue;
      }
      const [x, y] = middleOf(area);
      const isInWindow = least(inView(area, one.measured.hidingBoxes, windowBox)) > 0;
      let probeIndex: number | undefined;
      if (isInWindow) {
        probeIndex = probes.length;
        probes.push({ oneId: one.measured.nodeId, otherId: other.measured.nodeId, x, y });
      }
      planned.push({ one, other, pixels: least(area), probeIndex });
    }
  }
  return planned;
}

export function resolvePastKey(
  entries: readonly PlannedPastKey[],
  occlusion: OcclusionOutcome | undefined,
): TextFault | undefined {
  for (const entry of entries) {
    const visibleFlags = occlusion?.pastKey[entry.probeIndex];
    const off = Math.max(
      0,
      ...entry.lineAcross.filter((_across, index) => visibleFlags?.[index] ?? true),
    );
    if (off > slack) {
      return faultOf("spill", {
        where: entry.text.measured.where,
        text: entry.text.measured.text,
        other: entry.otherWhere,
        pixels: off,
      });
    }
  }
  return undefined;
}

export function resolveCover(
  entries: readonly PlannedCover[],
  occlusion: OcclusionOutcome | undefined,
): TextFault | undefined {
  for (const entry of entries) {
    const outcome = occlusion?.cover[entry.probeIndex];
    if (
      outcome &&
      outcome.foreignCount > 0 &&
      outcome.foreignCount < outcome.totalCount &&
      outcome.firstOther
    ) {
      return faultOf("covered", {
        where: entry.text.measured.where,
        text: entry.text.measured.text,
        other: outcome.firstOther,
        pixels: entry.pixels,
      });
    }
  }
  return undefined;
}
