import type { Given } from "../../core/settings.ts";
import type { Names } from "../../core/wire.ts";

/** The script beside the page. Both hear each other by events whose names only the two know. */
export function pageWorld({ world, pageSettings }: Names) {
  const ask = (detail: "hold" | "go on" | "settings"): void =>
    void dispatchEvent(new CustomEvent(world, { detail }));
  return {
    hold: (isHeld: boolean): void => ask(isHeld ? "hold" : "go on"),
    onSettings(hear: (page: Given) => void, signal: AbortSignal): void {
      addEventListener(
        pageSettings,
        (event) => {
          const { detail } = event as CustomEvent<string | null>;
          const page: unknown = detail ? JSON.parse(detail) : {};
          hear(typeof page === "object" && page !== null ? (page as Given) : {});
        },
        { signal },
      );
      ask("settings");
    },
  };
}
