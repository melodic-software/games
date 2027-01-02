import type { Delivery } from "../../core/deliver.ts";

export const repliesFrom = (address: string): Pick<Delivery, "onReply"> => ({
  onReply(hear) {
    let source = listen();
    function listen(): EventSource {
      const next = new EventSource(address, { withCredentials: true });
      next.addEventListener("message", ({ data }) => hear(JSON.parse(data)));
      return next;
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && source.readyState === EventSource.CLOSED) {
        source = listen();
      }
    });
  },
});
