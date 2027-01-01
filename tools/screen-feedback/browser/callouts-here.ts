import type { FramesAround } from "../core/frames.ts";
import type { Callout } from "../core/generated/feedback-log.ts";
import { pageAt } from "../core/url.ts";
import type { View } from "./slice.ts";
import { urlHere } from "./surface/describe.ts";

export const calloutsHere = (
  { state }: Pick<View, "state">,
  frames?: FramesAround,
): readonly Callout[] =>
  state.calloutsByPage.get(pageAt(frames?.at(-1)?.source ?? urlHere()))?.callouts ?? [];
