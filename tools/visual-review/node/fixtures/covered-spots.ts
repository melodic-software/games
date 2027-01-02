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

async function zoomOut(page: Page): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.move(width / 4, height / 4);
  await page.mouse.wheel(0, 5000);
  await page.waitForFunction(() => {
    const [pane, image] = [".pane", ".pane img"].map((selector) =>
      document.querySelector(selector)?.getBoundingClientRect(),
    );
    return pane && image && image.width <= pane.width + 1 && image.height <= pane.height + 1;
  });
}

/** How many of 1600 spots on each picture the feedback tool covers wherever the pictures are dragged. */
export async function unreachableSpots(page: Page): Promise<number[]> {
  await zoomOut(page);
  const found: Set<string>[] = [];
  for (const spot of edges.flatMap((across) => edges.map((down) => ({ across, down })))) {
    await dragToMiddle(page, spot);
    for (const [index, { free }] of (await shownSpots(page)).entries()) {
      found[index] = new Set([...(found[index] ?? []), ...free]);
    }
  }
  return found.map(({ size }) => perSide * perSide - size);
}

/** The words of every control below the pictures that lies under the feedback tool, if only with a corner. */
export const coveredControls = (page: Page): Promise<string[]> =>
  page.locator('[data-screen="visual-review"] footer button').evaluateAll((controls) =>
    controls
      .filter((control) => control.checkVisibility())
      .filter((control) => {
        const { left, top, right, bottom } = control.getBoundingClientRect();
        return [left + 2, right - 2].some((x) =>
          [top + 2, bottom - 2].some((y) =>
            document.elementFromPoint(x, y)?.closest("[data-screen-feedback]"),
          ),
        );
      })
      .map((control) => control.textContent ?? ""),
  );
