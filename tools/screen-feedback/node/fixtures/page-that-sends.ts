import { openInPage, picturesOf, wordsOf } from "../../browser/in-page.ts";

interface Report {
  readonly id: string;
  readonly words: string;
  readonly pictures: readonly number[];
}
interface Page {
  readonly isOffline: boolean;
  sendReport(report: Report): Promise<void>;
}
const page = globalThis as unknown as Page;

openInPage({
  name: "sample",
  goal: "the makers of the sample",
  delivery: (readFile) => ({
    outlivesPage: () => false,
    async send({ id, items: [item] }) {
      if (page.isOffline) {
        return { is: "unknown" };
      }
      const files = await Promise.all(picturesOf(item).map((one) => readFile(one.id)));
      const pictures = files.map((content) => content?.length ?? 0);
      await page.sendReport({ id, words: wordsOf(item), pictures });
      return { is: "taken" };
    },
  }),
});
