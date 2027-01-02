import { commentAtPlace, openInPage } from "../../browser/in-page.ts";

interface How {
  readonly kept?: number;
  readonly place?: (index: number) => { name: string; place: unknown };
}
const { kept, place } = globalThis as unknown as How;
const received: unknown[] = [];
Object.assign(globalThis, { received });

const keeping = (count: number) => ({
  comments: {
    read: () =>
      Array.from({ length: count }, (_, index) =>
        commentAtPlace(place?.(index) ?? { name: "Place" }, { text: `Comment ${index + 1}` }),
      ),
    keep: () => undefined,
  },
});
const sending = {
  storageName: "measured",
  destination: "the sample",
  delivery: () => ({
    outlivesPage: () => false,
    async send({ item }: { readonly item: unknown }) {
      received.push(item);
      return { status: "accepted" } as const;
    },
  }),
};
openInPage(kept === undefined ? sending : keeping(kept));
