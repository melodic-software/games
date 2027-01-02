import { icon, make } from "@melodic-software/design-system";

import { pictureAddress } from "./api-client.ts";
import type { NamedPicture, NamedRound } from "./messages.ts";
import { letterOf, roundWords, verdictIcons, word } from "./strings.ts";
import { bestOf, headlineOf, whatIsNext } from "./summary.ts";

const sumOf = (numbers: readonly number[]): number => numbers.reduce((sum, one) => sum + one, 0);

function shapeOf(round: NamedRound): number {
  const best = bestOf(round);
  return best ? best.shape : 1 / sumOf(round.pictures.map(({ shape }) => 1 / shape));
}

function drawRound(round: NamedRound): HTMLElement {
  const best = bestOf(round);
  const draw = ({ mark }: NamedPicture, alt: string): HTMLElement =>
    make("img", { src: pictureAddress(mark), alt });
  const pictures = best
    ? [draw(best, word("end.best", { round: roundWords(round) }))]
    : round.pictures.map((one, index) =>
        draw(one, word("end.rejected", { letter: letterOf(index) })),
      );
  const said = best
    ? make("b", {}, icon("best"), best.generator)
    : make("b", {}, icon(verdictIcons.rejected), word("judge.noneGoodEnough"));
  const node = make(
    "figure",
    { class: best ? "outcome" : "outcome nobody" },
    make("div", { class: "outcome-pictures" }, ...pictures),
    make(
      "figcaption",
      {},
      make("small", { class: "quieter" }, roundWords(round)),
      said,
      make("p", { class: "next-step" }, whatIsNext(round)),
    ),
  );
  node.style.setProperty("--shape", `${shapeOf(round)}`);
  return node;
}

/** The last thing on the page. It is ready once its pictures are, because the program ends right after. */
export async function ending(rounds: readonly NamedRound[]): Promise<HTMLElement> {
  const row = make("div", { class: "outcomes" }, ...rounds.map(drawRound));
  row.style.setProperty("--shapes", `${sumOf(rounds.map(shapeOf))}`);
  row.style.setProperty("--gaps", `${rounds.length - 1}`);
  await Promise.allSettled([...row.querySelectorAll("img")].map((image) => image.decode()));
  return make(
    "main",
    { class: "ending takes-hands", tabindex: -1 },
    make("h1", {}, headlineOf(rounds)),
    make("div", { class: "outcomes-place" }, row),
    make("p", { class: "quieter" }, word("end.saved")),
  );
}
