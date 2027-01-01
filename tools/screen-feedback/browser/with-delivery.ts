import { type Delivery, openDeliveries, patienceMilliseconds } from "../core/deliver.ts";
import { limits } from "../core/limits.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import type { Given } from "../core/settings.ts";
import { hearAdapter } from "./adapters/hear-adapter.ts";
import { pictureLimits } from "./deliveries/attach.ts";
import { type FromAuthor, showFromAuthor } from "./from-author.ts";
import { openFeedback, type Ways } from "./open-feedback.ts";
import { type LoadCamera, pictureFrom } from "./picture/load-picture.ts";
import { sessionInPage } from "./sessions/in-page.ts";
import { delivery, destinationOf } from "./slices/delivery/delivery.ts";
import { slicesWith } from "./slices.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { onTheWayIn } from "./storage/on-the-way.ts";
import { withFallback } from "./storage/with-fallback.ts";
import { word } from "./strings.ts";
import { urlHere } from "./surface/describe.ts";
import type { WasPassword } from "./surface/private.ts";
import { toolsIn } from "./tools-in.ts";

export type ReadFile = (id: string) => Promise<Uint8Array | undefined>;
export interface Destination {
  readonly destination: string;
  readonly notice?: string;
  readonly version?: string;
  readonly settings?: Given;
  delivery(readFile: ReadFile): Delivery;
}
interface Around extends Pick<Ways, "shown" | "opening" | "isUnfolded"> {
  readonly storageName: string;
  readonly loadCamera: LoadCamera;
  readonly wasPassword: WasPassword;
  readonly isPointing: boolean;
  readonly isAsked: boolean;
  fromAuthor(): Promise<FromAuthor>;
}

const ownPictures = pictureLimits.most - 1;
const untilThePageEnds = new AbortController().signal;

export function openWithDelivery(given: Destination, around: Around): void {
  const { storageName, loadCamera, wasPassword, isPointing, isAsked, shown, opening } = around;
  const { isUnfolded = false } = around;
  const { destination, notice = word("delivery.ready"), version } = given;
  const settings = openSettings(localSettings({ screenshots: "on-request", ...given.settings }));
  onSettingsElsewhere(settings.readAgain);

  const shownDelivery = delivery(notice);
  const keepsNothing = (): void => shownDelivery.tellNotKept("anything");
  const storing = indexedDbStorage(storageName, keepsNothing).then(
    (storage) => withFallback(storage, shownDelivery.tellNotKept),
    () => {
      keepsNothing();
      return memoryStorage();
    },
  );
  const opened = storing.then((storage) =>
    openSession(storage, settings, { itemsInBatch: 1, keepsFiles: "until-taken" }),
  );
  void Promise.all([opened, around.fromAuthor()])
    .then(([{ agent }, given]) => showFromAuthor(agent, urlHere(), given))
    .catch(reportError);
  const delivering = Promise.all([storing, opened]).then(
    ([{ sharing, readFile }, { openTab, agent }]) => {
      const { locks } = navigator as { readonly locks?: LockManager };
      const deliveries = openDeliveries({
        agent,
        delivery: given.delivery((id) => readFile(id, limits.fileBytes)),
        onTheWay: onTheWayIn(storageName, patienceMilliseconds),
        alone: async (act) =>
          sharing && locks ? locks.request(`${storageName} delivery`, act) : act(),
        changed: shownDelivery.tell,
      });
      openTab(untilThePageEnds).open((push) => {
        if (push.type === "session-state" || push.type === "event") {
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

  const slices = slicesWith(
    shownDelivery.slice(() => void delivering.then(({ tryAgain }) => tryAgain())),
    destinationOf(destination),
  );
  const takePicture = pictureFrom(loadCamera, { wasPassword });
  const tab = opened.then(({ openTab }) => openTab(untilThePageEnds));
  if (isPointing) {
    void tab.then(({ useTool }) => useTool(toolsIn(slices)[0].name));
  }
  openFeedback({
    session: () => ({ ...sessionInPage(tab), takePicture }),
    adapter: hearAdapter(),
    slices,
    hasReplies: false,
    hasRepository: false,
    marksFrames: true,
    details: ["browser"],
    ...(version !== undefined && { version }),
    files: { ...pictureLimits, most: ownPictures },
    takesOnePicture: true,
    pictureGaps: word("picture.gaps"),
    takesFocus: isAsked && !isPointing,
    isUnfolded,
    ...(shown && { shown }),
    ...(opening && { opening }),
  });
}
