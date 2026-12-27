import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { drawFirst, originOf, photograph, refuseWhenPaid, terms } from "../claude-draws.ts";
import type { Doors, Made, Order } from "../provider.ts";

export const name = "claude-drawing";
export { looksAt } from "../claude-draws.ts";

export async function make(order: Order, doors: Doors): Promise<Made> {
  await refuseWhenPaid(order);
  const { svg, models } = await drawFirst(order);
  const source = join(order.workFolder, "drawing.svg");
  await writeFile(source, svg);
  const folder = join(order.workFolder, "page");
  const file = await photograph(svg, { order, folder }, doors);
  return { file, source, origin: originOf(models), terms };
}
