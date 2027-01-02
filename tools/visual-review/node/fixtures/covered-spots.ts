import type { Page } from "@melodic-software/browser-fixtures";

/** How many of 1600 spots on each picture that its pane shows lie under the feedback tool. */
export const coveredSpots = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const steps = Array.from({ length: 40 }, (_, step) => (step + 0.5) / 40);
    return [...document.querySelectorAll(".pane img")].map((image) => {
      const { left, top, width, height } = image.getBoundingClientRect();
      const pane = (image.closest(".pane") ?? image).getBoundingClientRect();
      const isShown = (x: number, y: number): boolean =>
        x >= pane.left && x < pane.right && y >= pane.top && y < pane.bottom;
      return steps
        .flatMap((x) => steps.map((y) => [left + x * width, top + y * height] as const))
        .filter(
          ([x, y]) =>
            isShown(x, y) && document.elementFromPoint(x, y)?.closest("[data-screen-feedback]"),
        ).length;
    });
  });
