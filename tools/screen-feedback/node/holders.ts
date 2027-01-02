import type { ServerResponse } from "node:http";

export const isHeld = 202;

/** Programs that keep the session open without a page, each with a request that stays open. */
export function holders(changed: () => void) {
  const all = new Set<ServerResponse>();
  return {
    count: (): number => all.size,
    add(response: ServerResponse): void {
      all.add(response);
      response.once("close", () => {
        all.delete(response);
        changed();
      });
      response.writeHead(isHeld).flushHeaders();
      changed();
    },
    close(): void {
      for (const response of all) {
        response.end();
      }
    },
  };
}
