import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanCaptions,
  formatVtt,
  formatVttTimestamp,
  parseCaptions,
  stripInlineTags,
} from "./caption-cleaner.ts";

test("cleanCaptions deduplicates rolling WebVTT cues and strips inline tags", () => {
  const raw = [
    "WEBVTT",
    "",
    "00:00:00.000 --> 00:00:01.000",
    "Hello<00:00:00.500><c> world</c>",
    "",
    "00:00:01.000 --> 00:00:02.000",
    "Hello world",
    "this is rolling &amp; clean.",
    "",
    "00:00:02.000 --> 00:00:03.200",
    "this is rolling &amp; clean.",
    "Next sentence arrives.",
  ].join("\n");

  const cleaned = cleanCaptions(raw);
  assert.equal(cleaned.outputCueCount, 2);
  assert.equal(cleaned.cues[0]?.text, "Hello world this is rolling & clean.");
  assert.equal(cleaned.cues[1]?.text, "Next sentence arrives.");
  assert.ok(
    cleaned.transcript.includes(
      "[0:00] Hello world this is rolling & clean. Next sentence arrives.",
    ),
  );
});

test("cleanCaptions handles SubRip SRT format and rolling duplicate phrases", () => {
  const srt = [
    "1",
    "00:00:01,000 --> 00:00:03,000",
    "the system runs the system runs cleanly &quot;now&quot;.",
    "",
    "2",
    "00:00:03,000 --> 00:00:05,000",
    "Done done.",
  ].join("\n");

  const cleaned = cleanCaptions(srt);
  assert.equal(cleaned.outputCueCount, 2);
  assert.equal(cleaned.cues[0]?.text, 'the system runs cleanly "now".');
  assert.equal(cleaned.cues[1]?.text, "Done done.");
});

test("cleanCaptions preserves repeated phrase after long silence instead of dropping as carryover", () => {
  const raw = [
    "WEBVTT",
    "",
    "00:00:00.000 --> 00:00:02.000",
    "First sentence.",
    "Thank you.",
    "",
    "00:01:00.000 --> 00:01:02.000",
    "Thank you.",
  ].join("\n");

  const cleaned = cleanCaptions(raw);
  assert.equal(cleaned.outputCueCount, 2);
  assert.equal(cleaned.cues[0]?.text, "First sentence. Thank you.");
  assert.equal(cleaned.cues[1]?.text, "Thank you.");
  assert.equal(cleaned.cues[1]?.startSec, 60);
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const cueOf = (text: string) => `WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n${text}\n`;

for (const [written, text] of [
  ["5 < 6 and 7 > 3", "5 < 6 and 7 > 3"],
  ["I <3 you", "I <3 you"],
  ["write &lt;b&gt; for bold", "write <b> for bold"],
  ["write &amp;lt; for less", "write &lt; for less"],
  ["from a --&gt; to b", "from a --> to b"],
  ["AT&T", "AT&T"],
  ["<v.loud Ann>hi <00:00:00.500><c.red>you</c>", "hi you"],
  ['<font color="red">red</font> <i>kite</i>', "red kite"],
  ["<<b>script>kite", "kite"],
] as const) {
  test(`the caption ${written} reads ${text}, also after a second cleaning`, () => {
    const once = cleanCaptions(cueOf(written));
    assert.equal(once.cues[0]?.text, text);
    const twice = cleanCaptions(once.vtt);
    assert.equal(twice.cues[0]?.text, text);
    assert.equal(twice.vtt, once.vtt);
  });
}

test("property: any text comes back from WebVTT as it was, and no tag survives", () => {
  const rand = mulberry32(0x7a65);
  const pieces = ["<", ">", "&", "/", "b", "lt;", "&amp;", "-->", "<b>", "</b>", "1:2", " kite "];
  for (let trial = 0; trial < 2_000; trial += 1) {
    const all = Array.from({ length: 1 + Math.floor(rand() * 8) }, () => {
      return pieces[Math.floor(rand() * pieces.length)] ?? "";
    });
    const text = `a${all.join("")}`.replace(/\s+/g, " ").trim();
    const [cue] = parseCaptions(formatVtt([{ startSec: 0, endSec: 1, text }]));
    assert.equal(cue?.text, text);
    assert.doesNotMatch(stripInlineTags(text), /<\/?[a-z][^<>]*>/i, text);
  }
});

const VOCAB = [
  "alpha",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
  "india",
  "juliet",
];

interface GeneratedCue {
  readonly startSec: number;
  readonly endSec: number;
  readonly lines: readonly string[];
}

function generateRollingCorpus(rand: () => number): readonly GeneratedCue[] {
  const count = 1 + Math.floor(rand() * 14);
  const cues: GeneratedCue[] = [];
  let cursor = Math.round(rand() * 5000) / 1000;
  let lastLine = "";

  for (let i = 0; i < count; i += 1) {
    const step = rand() < 0.3 ? 0 : Math.round((rand() * 2.5 - 0.3) * 1000) / 1000;
    cursor = Math.max(0, Math.round((cursor + step) * 1000) / 1000);
    const duration = Math.round((0.2 + rand() * 2.5) * 1000) / 1000;
    const words = Array.from(
      { length: 1 + Math.floor(rand() * 5) },
      () => VOCAB[Math.floor(rand() * VOCAB.length)] ?? "alpha",
    );
    const line =
      rand() < 0.25 ? `${words.join(" ")}<00:00:01.000><c> ${words[0]}</c>` : words.join(" ");

    const lines: string[] = [];
    if (lastLine.length > 0 && rand() < 0.45) {
      lines.push(lastLine);
    }
    if (rand() < 0.3 && lastLine.length > 0) {
      lines.push(`${lastLine} ${line}`);
    } else {
      lines.push(line);
    }
    lastLine = line;
    cues.push({ startSec: cursor, endSec: Math.round((cursor + duration) * 1000) / 1000, lines });
  }
  return cues;
}

function renderCorpus(cues: readonly GeneratedCue[], useSrt: boolean): string {
  if (useSrt) {
    return cues
      .map((c, idx) => {
        const s = formatVttTimestamp(c.startSec).replace(".", ",");
        const e = formatVttTimestamp(c.endSec).replace(".", ",");
        return `${idx + 1}\n${s} --> ${e}\n${c.lines.join("\n")}`;
      })
      .join("\n\n");
  }
  return `WEBVTT\n\n${cues.map((c) => `${formatVttTimestamp(c.startSec)} --> ${formatVttTimestamp(c.endSec)}\n${c.lines.join("\n")}`).join("\n\n")}\n`;
}

function shrinkCounterexample(
  cues: readonly GeneratedCue[],
  fails: (candidate: readonly GeneratedCue[]) => boolean,
): readonly GeneratedCue[] {
  let current = [...cues];
  for (let changed = true; changed && current.length > 1; ) {
    changed = false;
    for (let i = 0; i < current.length; i += 1) {
      const reduced = [...current.slice(0, i), ...current.slice(i + 1)];
      if (fails(reduced)) {
        current = reduced;
        changed = true;
        break;
      }
    }
  }
  return current;
}

function checkCueInvariants(
  cues: readonly { readonly startSec: number; readonly endSec: number; readonly text: string }[],
): string | undefined {
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (!cue) {
      continue;
    }
    if (cue.startSec < 0 || cue.endSec < cue.startSec) {
      return `invalid cue bounds at index ${i}`;
    }
    if (cue.text.trim().length === 0) {
      return `empty cue text at index ${i}`;
    }
    const prev = i > 0 ? cues[i - 1] : undefined;
    if (prev && cue.startSec < prev.startSec) {
      return `non-monotonic startSec at index ${i}`;
    }
  }
  return undefined;
}

function checkCorpusProperties(
  candidate: readonly GeneratedCue[],
  useSrt: boolean,
): string | undefined {
  const once = cleanCaptions(renderCorpus(candidate, useSrt));
  const twice = cleanCaptions(once.vtt);
  if (once.vtt !== twice.vtt || once.outputCueCount !== twice.outputCueCount) {
    return "idempotency violated";
  }
  const cueProblem = checkCueInvariants(once.cues);
  if (cueProblem !== undefined) {
    return cueProblem;
  }
  if (candidate.length > 0 && once.cues.length === 0) {
    return "non-empty preservation violated";
  }
  return undefined;
}

test("property: cleanCaptions is idempotent, monotonic, and preserves non-empty captions across 150 corpora", () => {
  const rand = mulberry32(0x5eed1234);

  for (let trial = 0; trial < 150; trial += 1) {
    const corpus = generateRollingCorpus(rand);
    const useSrt = trial % 3 === 0;
    const failure = checkCorpusProperties(corpus, useSrt);
    const detail =
      failure === undefined
        ? ""
        : `Trial ${trial} failed (${failure}) on shrunk corpus: ${JSON.stringify(shrinkCounterexample(corpus, (c) => checkCorpusProperties(c, useSrt) !== undefined))}`;
    assert.equal(failure, undefined, detail);
  }
});
