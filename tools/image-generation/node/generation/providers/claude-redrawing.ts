import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  askClaude,
  drawFirst,
  drawingRules,
  originOf,
  photograph,
  refuseWhenPaid,
  terms,
} from "../claude-draws.ts";
import {
  type Doors,
  type GeneratorSettings,
  type Made,
  millisecondsPerSecond,
  type Order,
} from "../provider.ts";
import { refuseWith } from "../run-program.ts";

export const name = "claude-redrawing";
export { looksAt } from "../claude-draws.ts";
export const passesFor = ({ looks }: Pick<GeneratorSettings, "looks">): number =>
  1 + Math.max(0, looks);

const content = "NOTHING TO CHANGE";

const remainingSeconds = (deadline: number | undefined): number | undefined =>
  deadline === undefined
    ? undefined
    : Math.max(0, Math.round((deadline - Date.now()) / millisecondsPerSecond));

const paceFor = (look: number, looks: number, secondsLeft: number | undefined): string => {
  const time = secondsLeft === undefined ? "" : `; about ${secondsLeft} seconds remain`;
  return `This is look ${look} of ${looks}${time}.`;
};

const taskFor = (order: Order, look: number, secondsLeft: number | undefined): string =>
  `drawing.png is a photograph of a picture that you drew from the brief below, and drawing.svg is its source. You have not seen the photograph before.
${paceFor(look, order.looks, secondsLeft)}
Look at the photograph first, beside the brief, and judge it strictly. Then read the source.
Name what is wrong, the worst first: what the brief asks for and the picture lacks, what cannot be recognized, what is broken, out of proportion or clumsy. Write one line for each, starting with "- ".
Then draw the picture again so that this is put right. Keep what works. Start from nothing when the structure itself is wrong. ${drawingRules(order)}
Answer with the lines and then the whole SVG source. When nothing is worth a change, answer ${content} and give no SVG.

${order.words}`;

const escaped = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function withFindings(svg: string, findings: readonly string[]): string {
  const looks = findings.map((found, index) => `Look ${index + 1}\n${found}`).join("\n\n");
  const end = svg.lastIndexOf("</svg>");
  return `${svg.slice(0, end)}<metadata>${escaped(looks)}</metadata></svg>`;
}

/** Draws, looks at a photograph of the drawing, and draws it again. The last one that loads is kept, whatever happens later. */
export async function make(order: Order, doors: Doors): Promise<Made> {
  await refuseWhenPaid(order);
  const { workFolder, looks } = order;

  async function show(svg: string, turn: number): Promise<{ svg: string; file: string }> {
    const folder = join(workFolder, `page-${turn}`);
    const file = await photograph(svg, { order, folder }, doors);
    await writeFile(join(workFolder, "drawing.svg"), svg);
    await copyFile(file, join(workFolder, "drawing.png"));
    return { svg, file };
  }

  const first = await drawFirst(order);
  let drawing = await show(first.svg, 0);
  const findings: string[] = [];
  let ending = "";
  while (findings.length < looks && !ending) {
    const look = findings.length + 1;
    console.error(`${name} looks at its picture, ${look} of ${looks}.`);
    try {
      const { svg, words } = await askClaude(
        taskFor(order, look, remainingSeconds(order.deadline)),
        { order, mayRead: true },
      );
      if (svg) {
        drawing = await show(svg, look);
      } else if (words.includes(content)) {
        ending = ", then found nothing to change";
      } else {
        refuseWith(words);
      }
      findings.push(words);
    } catch (error) {
      ending = ", then stopped early";
      console.error(
        `\n!!! ${name} stopped at look ${look}. Its last good drawing is kept. !!! ${(error as Error).message}\n`,
      );
    }
  }
  const source = join(workFolder, "with-findings.svg");
  await writeFile(source, withFindings(drawing.svg, findings));
  const how = `, looked at ${findings.length} times${ending}`;
  return { file: drawing.file, source, origin: originOf(first.models, how), terms };
}
