import type { Page } from "@melodic-software/browser-fixtures";

interface Spot {
  readonly across: number;
  readonly down: number;
}

const edges = [0, 0.25, 0.5, 0.75, 1];
const perSide = 40;

const shownSpots = (page: Page): Promise<{ free: string[]; covered: string[] }[]> =>
  page.evaluate((count) => {
    const steps = Array.from({ length: count }, (_, step) => (step + 0.5) / count);
    const spots = steps.flatMap((across) => steps.map((down) => ({ across, down })));
    return [...document.querySelectorAll(".pane img")].map((image) => {
      const { left, top, width, height } = image.getBoundingClientRect();
      const pane = (image.closest(".pane") ?? image).getBoundingClientRect();
      const shown = spots
        .map(({ across, down }) => ({
          name: `${across} ${down}`,
          x: left + across * width,
          y: top + down * height,
        }))
        .filter(({ x, y }) => x >= pane.left && x < pane.right && y >= pane.top && y < pane.bottom);
      const isCovered = ({ x, y }: { x: number; y: number }): boolean =>
        Boolean(document.elementFromPoint(x, y)?.closest("[data-screen-feedback]"));
      return {
        free: shown.filter((spot) => !isCovered(spot)).map(({ name }) => name),
        covered: shown.filter(isCovered).map(({ name }) => name),
      };
    });
  }, perSide);

/** How many of 1600 spots on each picture that its pane shows lie under the feedback tool. */
export const coveredSpots = async (page: Page): Promise<number[]> =>
  (await shownSpots(page)).map(({ covered }) => covered.length);

async function dragToMiddle(page: Page, spot: Spot): Promise<void> {
  const { from, to } = await page.evaluate(({ across, down }) => {
    const boxOf = (selector: string): DOMRect =>
      document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
    const [pane, image] = [boxOf(".pane"), boxOf(".pane img")];
    const middle = { x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 };
    return {
      from: middle,
      to: {
        x: 2 * middle.x - image.left - across * image.width,
        y: 2 * middle.y - image.top - down * image.height,
      },
    };
  }, spot);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

/** How many of 1600 spots on each picture the feedback tool covers wherever the pictures are dragged. */
export async function unreachableSpots(page: Page): Promise<number[]> {
  const found: Set<string>[] = [];
  for (const spot of edges.flatMap((across) => edges.map((down) => ({ across, down })))) {
    await dragToMiddle(page, spot);
    for (const [index, { free }] of (await shownSpots(page)).entries()) {
      found[index] = new Set([...(found[index] ?? []), ...free]);
    }
  }
  return found.map(({ size }) => perSide * perSide - size);
}
