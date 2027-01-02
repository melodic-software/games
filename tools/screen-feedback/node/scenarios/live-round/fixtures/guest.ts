import { openInPage } from "../../../../browser/in-page.ts";

declare const sendToHost: (comment: unknown) => void;

openInPage({
  storageName: "round",
  destination: "the host of this round",
  delivery: () => ({
    outlivesPage: () => false,
    send({ item }) {
      sendToHost(item);
      return Promise.resolve({ status: "accepted" });
    },
  }),
});
