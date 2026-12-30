import type { Place } from "./resolve.ts";

const patienceMilliseconds = 1000;

/** Opens what is folded around a thing, takes a film to its time, and scrolls there. */
export async function goTo({ element, range, seconds, bringIntoView }: Place): Promise<void> {
  if (bringIntoView) {
    bringIntoView();
    return;
  }
  for (
    let folded = element.closest("details:not([open])");
    folded;
    folded = folded.closest("details:not([open])")
  ) {
    folded.toggleAttribute("open", true);
  }
  if (element instanceof HTMLVideoElement && seconds !== undefined) {
    element.pause();
    if (element.currentTime !== seconds) {
      const isThere = new Promise((resolve) =>
        element.addEventListener("timeupdate", resolve, { once: true }),
      );
      element.currentTime = seconds;
      await Promise.race([
        isThere,
        new Promise((resolve) => setTimeout(resolve, patienceMilliseconds)),
      ]);
    }
  }
  const holder = range?.startContainer.parentElement ?? element;
  holder.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
}
