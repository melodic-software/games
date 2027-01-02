import { openInPage } from "../../browser/in-page.ts";

openInPage({
  storageName: "without a camera",
  destination: "nobody",
  delivery: () => ({
    outlivesPage: () => false,
    send: () => Promise.resolve({ status: "unknown" }),
  }),
});
