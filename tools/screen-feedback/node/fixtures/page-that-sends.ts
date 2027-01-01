import { openInPage, picturesOf, textOf } from "../../browser/in-page.ts";

interface Report {
  readonly id: string;
  readonly text: string;
  readonly pictures: readonly number[];
}
interface Page {
  readonly isOffline: boolean;
  sendReport(report: Report): Promise<void>;
}
const page = globalThis as unknown as Page;

openInPage({
  storageName: "sample",
  destination: "the makers of the sample",
  delivery: (readFile) => ({
    outlivesPage: () => false,
    async send({ id, items: [item] }) {
      if (page.isOffline) {
        return { status: "unknown" };
      }
      const files = await Promise.all(picturesOf(item).map((one) => readFile(one.id)));
      const pictures = files.map((content) => content?.length ?? 0);
      await page.sendReport({ id, text: textOf(item), pictures });
      return { status: "accepted" };
    },
  }),
});
