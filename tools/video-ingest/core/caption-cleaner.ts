export interface CaptionCue {
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}
interface ParsedCue extends CaptionCue {
  readonly lines: readonly string[];
}
export interface CleanedCaptions {
  readonly cues: readonly CaptionCue[];
  readonly vtt: string;
  readonly transcript: string;
  readonly inputCueCount: number;
  readonly outputCueCount: number;
}

const TIMESTAMP_RANGE =
  /(\d{2}:\d{2}:\d{2}[.,]\d{3}|\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3}|\d{2}:\d{2}[.,]\d{3})/;
const WS_RUN = /\s+/g;
const SENTENCE_END = /[.?!]$/;
const ENTITIES: Readonly<Record<string, string>> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
const ENTITY_RE = /&(?:nbsp|amp|lt|gt|quot|#39);/gi;
const ADJACENT_EPSILON = 0.05;
const MAX_EXTENSION_GAP = 0.5;
const roundMs = (sec: number): number => Math.max(0, Math.round(sec * 1000) / 1000);
const foldKey = (text: string): string => text.toLowerCase().replace(WS_RUN, " ").trim();
const INLINE_TAG = /<(?:\/?[a-z][^<>]*|\d+:[\d:.]+)>/gi;
const collapseSpaces = (text: string): string => text.replace(WS_RUN, " ").trim();
const decodeEntities = (text: string): string =>
  text.replace(ENTITY_RE, (m) => ENTITIES[m.toLowerCase()] ?? m);
const encodeEntities = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Repeats, because taking one tag out can join the halves of another. */
export function stripInlineTags(text: string): string {
  let rest = text;
  let before: string;
  do {
    before = rest;
    rest = before.replace(INLINE_TAG, "");
  } while (rest !== before);
  return rest;
}

export function parseTimestampSec(stamp: string): number {
  const parts = stamp.replace(",", ".").split(":");
  return parts.length === 3
    ? Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
    : Number(parts[0]) * 60 + Number(parts[1]);
}

export function formatVttTimestamp(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(msTotal / 3_600_000))}:${p(Math.floor((msTotal % 3_600_000) / 60_000))}:${p(Math.floor((msTotal % 60_000) / 1000))}.${p(msTotal % 1000, 3)}`;
}

function collapseDuplicateRuns(text: string): string {
  let cur = text
    .split(" ")
    .filter(Boolean)
    .filter((w, i, arr) => i === 0 || arr[i - 1]?.toLowerCase() !== w.toLowerCase());
  for (let changed = true; changed && cur.length >= 4; ) {
    changed = false;
    outer: for (let len = Math.min(12, Math.floor(cur.length / 2)); len >= 2; len -= 1) {
      for (let s = 0; s + len * 2 <= cur.length; s += 1) {
        if (
          cur
            .slice(s, s + len)
            .join(" ")
            .toLowerCase() ===
          cur
            .slice(s + len, s + len * 2)
            .join(" ")
            .toLowerCase()
        ) {
          cur = [...cur.slice(0, s + len), ...cur.slice(s + len * 2)];
          changed = true;
          break outer;
        }
      }
    }
  }
  return cur.join(" ");
}

function readCueLines(
  rawLines: readonly string[],
  startIndex: number,
): {
  readonly lines: readonly string[];
  readonly nextIndex: number;
} {
  const lines: string[] = [];
  let i = startIndex;
  for (; i < rawLines.length; i += 1) {
    const candidate = rawLines[i]?.trim() ?? "";
    if (candidate === "" || candidate.includes("-->")) {
      break;
    }
    const cleaned = collapseSpaces(decodeEntities(stripInlineTags(candidate)));
    if (cleaned.length > 0 && foldKey(cleaned) !== foldKey(lines.at(-1) ?? "")) {
      lines.push(cleaned);
    }
  }
  return { lines, nextIndex: i };
}

export function parseCaptions(source: string): readonly ParsedCue[] {
  const cues: ParsedCue[] = [];
  const rawLines = source.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < rawLines.length; ) {
    const match = TIMESTAMP_RANGE.exec(rawLines[i]?.trim() ?? "");
    if (!match?.[1] || !match[2]) {
      i += 1;
      continue;
    }
    const startSec = roundMs(parseTimestampSec(match[1]));
    const endSec = Math.max(startSec, roundMs(parseTimestampSec(match[2])));
    const { lines, nextIndex } = readCueLines(rawLines, i + 1);
    i = nextIndex;
    if (lines.length > 0) {
      cues.push({ startSec, endSec, text: lines.join(" "), lines });
    }
  }
  return cues;
}

function isWordPrefix(prefix: string, full: string): boolean {
  return prefix.length > 0 && (full === prefix || full.startsWith(`${prefix} `));
}

function canMergeCues(prev: ParsedCue, cue: ParsedCue): boolean {
  const gap = cue.startSec - prev.endSec;
  const [prevKey, cueKey] = [foldKey(prev.text), foldKey(cue.text)];
  return (
    (prevKey === cueKey && gap <= ADJACENT_EPSILON) ||
    (gap <= MAX_EXTENSION_GAP && isWordPrefix(prevKey, cueKey))
  );
}

function mergeProgressive(cues: readonly ParsedCue[]): readonly ParsedCue[] {
  const merged: ParsedCue[] = [];
  for (const cue of [...cues].sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec)) {
    const prev = merged.at(-1);
    if (prev && canMergeCues(prev, cue)) {
      const keepCue = foldKey(cue.text).length >= foldKey(prev.text).length;
      merged[merged.length - 1] = {
        startSec: Math.min(prev.startSec, cue.startSec),
        endSec: Math.max(prev.endSec, cue.endSec),
        text: keepCue ? cue.text : prev.text,
        lines: keepCue ? cue.lines : prev.lines,
      };
    } else {
      merged.push(cue);
    }
  }
  return merged;
}

function dropCarriedLines(cues: readonly ParsedCue[]): readonly CaptionCue[] {
  const kept: CaptionCue[] = [];
  let prevLast = "";
  let prevCount = 0;
  let prevEndSec = Number.NEGATIVE_INFINITY;
  for (const cue of cues) {
    const [first, last] = [cue.lines[0], cue.lines.at(-1)];
    const temporallyAdjacent = cue.startSec - prevEndSec <= MAX_EXTENSION_GAP;
    const carried =
      temporallyAdjacent &&
      first !== undefined &&
      Math.max(cue.lines.length, prevCount) > 1 &&
      foldKey(first) === prevLast;
    prevLast = last === undefined ? "" : foldKey(last);
    prevCount = cue.lines.length;
    prevEndSec = cue.endSec;
    if (!carried) {
      kept.push({ startSec: cue.startSec, endSec: cue.endSec, text: cue.text });
    } else if (cue.lines.length > 1) {
      kept.push({ startSec: cue.startSec, endSec: cue.endSec, text: cue.lines.slice(1).join(" ") });
    }
  }
  return kept;
}

export const formatVtt = (cues: readonly CaptionCue[]): string =>
  cues.length === 0
    ? "WEBVTT\n"
    : `WEBVTT\n\n${cues.map((c) => `${formatVttTimestamp(c.startSec)} --> ${formatVttTimestamp(c.endSec)}\n${encodeEntities(c.text)}`).join("\n\n")}\n`;

export function formatTranscriptText(cues: readonly CaptionCue[]): string {
  const paragraphs: string[] = [];
  let buf = "";
  let start = 0;
  let count = 0;
  const flush = (): void => {
    if (buf.length > 0) {
      paragraphs.push(
        `[${Math.floor(start / 60)}:${String(Math.floor(start % 60)).padStart(2, "0")}] ${buf}`,
      );
      buf = "";
      count = 0;
    }
  };
  for (const cue of cues) {
    if (buf.length > 0 && cue.startSec - start > 30) {
      flush();
    }
    start = buf.length === 0 ? cue.startSec : start;
    buf = buf.length === 0 ? cue.text : `${buf} ${cue.text}`;
    count += 1;
    if (SENTENCE_END.test(cue.text) && count >= 2) {
      flush();
    }
  }
  flush();
  return paragraphs.join("\n\n");
}

export function cleanCaptions(source: string): CleanedCaptions {
  const inputCues = parseCaptions(source);
  const preNormalized: ParsedCue[] = inputCues
    .map((cue) => {
      const lines = cue.lines
        .map((line) => collapseDuplicateRuns(collapseSpaces(line)))
        .filter(Boolean);
      const text = collapseDuplicateRuns(lines.join(" "));
      return { startSec: cue.startSec, endSec: cue.endSec, text, lines };
    })
    .filter((cue) => cue.text.length > 0);
  const afterCarry = dropCarriedLines(mergeProgressive(preNormalized)).map((cue) => {
    const text = collapseDuplicateRuns(collapseSpaces(cue.text));
    return { startSec: cue.startSec, endSec: cue.endSec, text, lines: [text] };
  });
  const cues: CaptionCue[] = [];
  const seen = new Set<string>();
  for (const cue of mergeProgressive(afterCarry.filter((c) => c.text.length > 0))) {
    const [startSec, endSec] = [
      roundMs(cue.startSec),
      Math.max(roundMs(cue.startSec), roundMs(cue.endSec)),
    ];
    const key = `${Math.round(startSec * 10) / 10}|${foldKey(cue.text)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const prev = cues.at(-1);
    if (
      prev &&
      foldKey(prev.text) === foldKey(cue.text) &&
      startSec - prev.endSec <= ADJACENT_EPSILON
    ) {
      cues[cues.length - 1] = {
        startSec: prev.startSec,
        endSec: Math.max(prev.endSec, endSec),
        text: prev.text,
      };
    } else {
      cues.push({ startSec, endSec, text: cue.text });
    }
  }
  return {
    cues,
    vtt: formatVtt(cues),
    transcript: formatTranscriptText(cues),
    inputCueCount: inputCues.length,
    outputCueCount: cues.length,
  };
}
