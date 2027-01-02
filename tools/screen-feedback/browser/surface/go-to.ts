import type { Place } from "./resolve.ts";

const patienceMilliseconds = 1000;

export async function goTo({ parts, bringIntoView }: Place): Promise<void> {
  if (bringIntoView) {
    bringIntoView();
    return;
  }
  const [{ element, range, seconds }] = parts;
  for (
    let collapsed = element.closest("details:not([open])");
    collapsed;
    collapsed = collapsed.closest("details:not([open])")
  ) {
    collapsed.toggleAttribute("open", true);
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
