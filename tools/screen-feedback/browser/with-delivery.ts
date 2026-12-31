import { type Delivery, openDeliveries, patienceMilliseconds } from "../core/deliver.ts";
import { limits } from "../core/limits.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import type { Given } from "../core/settings.ts";
import { pictureLimits } from "./deliveries/attach.ts";
import { openFeedback, type Ways } from "./open-feedback.ts";
import { type LoadCamera, pictureFrom } from "./picture/load-picture.ts";
import { hearPlace } from "./places/hear-place.ts";
import { sessionInPage } from "./sessions/in-page.ts";
import { delivery } from "./slices/delivery/delivery.ts";
import { slicesWith } from "./slices.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { onTheWayIn } from "./storage/on-the-way.ts";
import { withFallback } from "./storage/with-fallback.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/private.ts";
import { toolsIn } from "./tools-in.ts";

export type ReadFile = (id: string) => Promise<Uint8Array | undefined>;
export interface Reader {
  readonly goal: string;
  readonly notice?: string;
  readonly version?: string;
  readonly settings?: Given;
  delivery(readFile: ReadFile): Delivery;
}
interface Around extends Pick<Ways, "shown" | "opening"> {
  readonly nameOfStorage: string;
  readonly loadCamera: LoadCamera;
  readonly wasPassword: WasPassword;
  readonly isPointing: boolean;
  readonly isAsked: boolean;
}

const ownPictures = pictureLimits.most - 1;
const untilThePageEnds = new AbortController().signal;

export function openWithDelivery(given: Reader, around: Around): void {
  const { nameOfStorage, loadCamera, wasPassword, isPointing, isAsked, shown, opening } = around;
  const { goal, notice = word("delivery.ready"), version } = given;
  const settings = openSettings(localSettings({ screenshots: "on-request", ...given.settings }));
  onSettingsElsewhere(settings.readAgain);

  const reader = delivery({ notice, goal });
  const storing = indexedDbStorage(nameOfStorage, reader.keepsNothing).then(
    (storage) => withFallback(storage, reader.keepsNothing),
    () => {
      reader.keepsNothing();
      return memoryStorage();
    },
  );
  const opened = storing.then((storage) =>
    openSession(storage, settings, { itemsInBatch: 1, keepsFiles: "until-taken" }),
  );
  const delivering = Promise.all([storing, opened]).then(
    ([{ sharing, readFile }, { openTab, agent }]) => {
      const deliveries = openDeliveries({
        agent,
        delivery: given.delivery((id) => readFile(id, limits.fileBytes)),
        onTheWay: onTheWayIn(nameOfStorage, patienceMilliseconds),
        alone: async (act) =>
          sharing ? navigator.locks.request(`${nameOfStorage} delivery`, act) : act(),
        changed: reader.tell,
      });
      openTab(untilThePageEnds).open((push) => {
        if (push.type === "session-state" || push.type === "fact") {
          void deliveries.deliver();
        }
      }, untilThePageEnds);
      addEventListener("pagehide", deliveries.sendBeforeLeaving);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          deliveries.sendBeforeLeaving();
        }
      });
      return deliveries;
    },
  );
  addEventListener("online", () => void delivering.then(({ deliver }) => deliver()));

  const slices = slicesWith(reader.slice(() => void delivering.then(({ tryAgain }) => tryAgain())));
  const place = hearPlace();
  const takePicture = pictureFrom(loadCamera, { wasPassword, ofPlace: place.picture });
  const tab = opened.then(({ openTab }) => openTab(untilThePageEnds));
  if (isPointing) {
    void tab.then(({ useTool }) => useTool(toolsIn(slices)[0].name));
  }
  openFeedback({
    session: () => ({ ...sessionInPage(tab), takePicture }),
    place,
    slices,
    isAnswered: false,
    hasRepository: false,
    marksFrames: true,
    settingsOfNoUse: ["reload", "actions", "pageErrors", "failedRequests", "browser"],
    ...(version !== undefined && { version }),
    files: { ...pictureLimits, most: ownPictures },
    takesOnePicture: true,
    pictureGaps: word("picture.gaps"),
    takesFocus: isAsked && !isPointing,
    ...(shown && { shown }),
    ...(opening && { opening }),
  });
}
