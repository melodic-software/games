import type { PersonSession } from "../core/contracts.ts";
import { hearAdapter } from "./adapters/hear-adapter.ts";
import { pictureLimits } from "./deliveries/attach.ts";
import { openFeedback, type Ways } from "./open-feedback.ts";
import { type LoadCamera, pictureFrom } from "./picture/load-picture.ts";
import { sessionInPage } from "./sessions/in-page.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/private.ts";
import { toolsIn } from "./tools-in.ts";

export interface AroundSession extends Pick<Ways, "shown" | "opening" | "isExpanded" | "startsOn"> {
  readonly wasPassword: WasPassword;
  readonly isPointing: boolean;
  readonly isAsked: boolean;
}
interface Own
  extends Pick<Ways, "slices" | "hasReplies" | "hasReceiver" | "helpOfKind" | "version"> {
  readonly loadCamera?: LoadCamera;
}
interface Opened {
  openTab(closed: AbortSignal): PersonSession;
}

const ownPictures = pictureLimits.most - 1;
export const untilThePageEnds = new AbortController().signal;

export function openWithSession(
  opened: Promise<Opened>,
  { loadCamera, ...own }: Own,
  { wasPassword, isPointing, isAsked, ...around }: AroundSession,
): void {
  const takePicture = loadCamera && pictureFrom(loadCamera, { wasPassword });
  const tab = opened.then(({ openTab }) => openTab(untilThePageEnds));
  if (isPointing) {
    void tab.then(({ useTool }) => useTool(toolsIn(own.slices)[0].name));
  }
  openFeedback({
    ...around,
    ...own,
    session: () => ({ ...sessionInPage(tab), ...(takePicture && { takePicture }) }),
    adapter: hearAdapter(),
    hasAgent: false,
    hasRepository: false,
    marksFrames: true,
    isOutermost: true,
    details: ["browser"],
    ...(own.hasReceiver && {
      files: { ...pictureLimits, most: ownPictures },
      takesOnePicture: true,
      pictureGaps: word("picture.gaps"),
    }),
    takesFocus: isAsked && !isPointing,
  });
}
