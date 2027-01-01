import type { FramesAround } from "../core/frames.ts";
import type { Callout } from "../core/generated/feedback-log.ts";
import { pageAt } from "../core/url.ts";
import { isHidden } from "./controls.ts";
import type { View } from "./slice.ts";
import { urlHere } from "./surface/describe.ts";

export const calloutsHere = (
  { state, settings }: Pick<View, "settings" | "state">,
  frames?: FramesAround,
): readonly Callout[] => {
  const page = pageAt(frames?.at(-1)?.source ?? urlHere());
  return isHidden(settings.now, "callouts") ? [] : (state.calloutsByPage.get(page)?.callouts ?? []);
};
