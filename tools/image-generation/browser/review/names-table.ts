import { button, icon, type KeyAction, make } from "@melodic-software/design-system";

import { pictureAddress } from "./api-client.ts";
import { type NamedPicture, type NamedRound, type Verdict, verdicts } from "./messages.ts";
import { letterOf, roundWords, verdictIcons, verdictWords, word } from "./strings.ts";
import { headlineOf } from "./summary.ts";

interface Given {
  readonly rounds: readonly NamedRound[];
  readonly back: () => void;
  readonly finish: () => void;
}
type LetteredPicture = NamedPicture & { readonly letter: string };

const tallest = 0.9;

const drawVerdict = (verdict: Verdict): HTMLElement =>
  make(
    "p",
    { class: "said", "data-verdict": verdict },
    icon(verdictIcons[verdict]),
    verdictWords[verdict],
  );

function countsOf(pictures: readonly NamedPicture[]): string {
  return verdicts
    .map((verdict) => ({
      verdict: verdictWords[verdict],
      count: pictures.filter((one) => one.verdict === verdict).length,
    }))
    .filter(({ count }) => count > 0)
    .map((filling) => word("verdict.count", filling))
    .join(", ");
}

function generatorsIn(rounds: readonly NamedRound[]): string[] {
  const all = rounds.flatMap(({ pictures }) => pictures);
  const worth: Readonly<Record<Verdict, number>> = { best: all.length, usable: 1, rejected: 0 };
  const worthOf = (generator: string): number =>
    all
      .filter((one) => one.generator === generator)
      .reduce((sum, { verdict }) => sum + worth[verdict], 0);
  return [...new Set(all.map(({ generator }) => generator))].toSorted(
    (a, b) => worthOf(b) - worthOf(a),
  );
}

function drawPicture({
  letter,
  mark,
  generator,
  shape,
  verdict,
  note,
}: LetteredPicture): HTMLElement {
  const address = pictureAddress(mark);
  return make(
    "div",
    { class: shape < tallest ? "by-generator beside" : "by-generator", "data-verdict": verdict },
    make(
      "a",
      { href: address, target: "_blank", title: word("names.large") },
      make("img", { src: address, alt: word("names.pictureBy", { letter, generator }) }),
    ),
    make("div", {}, drawVerdict(verdict), note ? make("p", { class: "note" }, note) : undefined),
  );
}

function drawRound(round: NamedRound, generators: readonly string[]): HTMLElement {
  const pictures = round.pictures.map((one, index) => ({ ...one, letter: letterOf(index) }));
  const cells = generators.map((generator) => {
    const own = pictures.filter((one) => one.generator === generator);
    return own.length === 0
      ? make("td", { class: "none" }, word("names.nothing"))
      : make("td", {}, ...own.map(drawPicture));
  });
  const { remark } = round;
  const title = make(
    "div",
    { class: "round-name" },
    roundWords(round),
    remark ? make("small", {}, remark) : undefined,
  );
  return make("tr", {}, make("th", { scope: "row" }, title), ...cells);
}

/** A row for each round and a column for each generator. */
export function namesTable({ rounds, back, finish }: Given) {
  const generators = generatorsIn(rounds);
  const all = rounds.flatMap(({ pictures }) => pictures);
  const names = generators.map((generator) =>
    make(
      "th",
      { scope: "col" },
      generator,
      make("small", {}, countsOf(all.filter((one) => one.generator === generator))),
    ),
  );
  const head = make("thead", {}, make("tr", {}, make("td"), ...names));
  const scroll = make(
    "div",
    { class: "names-scroll", tabindex: 0, role: "region", "aria-label": word("title.names") },
    make(
      "table",
      {},
      head,
      make("tbody", {}, ...rounds.map((round) => drawRound(round, generators))),
    ),
  );
  scroll.style.setProperty("--generators", `${generators.length}`);
  const seen = new ResizeObserver(() => {
    scroll.style.setProperty("--head", `${head.offsetHeight}px`);
  });
  seen.observe(head);
  const group = word("title.names");
  const [enterKey, escapeKey] = [word("key.enter"), word("key.escape")];
  const keys: readonly KeyAction[] = [
    { keys: ["Enter"], shown: enterKey, does: word("names.finish"), group, press: finish },
    { keys: ["Escape"], shown: escapeKey, does: word("names.back"), group, press: back },
  ];
  return {
    node: make(
      "main",
      { class: "names takes-hands" },
      make(
        "header",
        { class: "panel" },
        make(
          "div",
          {},
          make("h1", { class: "title" }, headlineOf(rounds)),
          make("p", { class: "quieter" }, word("names.saved")),
        ),
        button({ words: word("names.back"), shortcut: escapeKey, icon: "back" }, back),
        button({ words: word("names.finish"), shortcut: enterKey }, finish, "go"),
      ),
      scroll,
    ),
    keys,
    dispose: () => seen.disconnect(),
    focus: (): void => scroll.focus({ preventScroll: true }),
  };
}
