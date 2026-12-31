import { openDeliveries } from "../core/deliver.ts";
import { limits } from "../core/limits.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import { attachFrom, pictureLimits } from "./deliveries/attach.ts";
import { intake, patienceMilliseconds } from "./deliveries/intake.ts";
import { openFeedback } from "./open-feedback.ts";
import { pictureFrom } from "./picture/load-picture.ts";
import { hearPlace } from "./places/hear-place.ts";
import type { Opening } from "./second-tap.ts";
import { sessionInPage } from "./sessions/in-page.ts";
import { delivery } from "./slices/delivery/delivery.ts";
import { slicesWith } from "./slices.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { onTheWayIn, partedIn } from "./storage/on-the-way.ts";
import { placeOf } from "./storage/what-waits.ts";
import { withFallback } from "./storage/with-fallback.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/private.ts";
import type { Tag } from "./tag.ts";
import { toolsIn } from "./tools-in.ts";

interface Wish {
  readonly isPointing: boolean;
  readonly isAsked: boolean;
  readonly opening?: Opening;
  readonly shown: () => void;
  readonly address: string;
  readonly wasPassword: WasPassword;
}
declare const PICTURE: string;

const ownPictures = pictureLimits.most - 1;
const untilThePageEnds = new AbortController().signal;

export function openHosted(tag: Tag, wish: Wish): void {
  const { isPointing, isAsked, address, wasPassword, shown, opening } = wish;
  const { repository, target } = tag.intake;
  const place = placeOf(tag.intake);
  const settings = openSettings(localSettings({ screenshots: "on-request", ...tag.settings }));
  onSettingsElsewhere(settings.readAgain);

  const goal = target === undefined ? repository : `${repository} #${target}`;
  const reader = delivery({ notice: tag.notice ?? word("delivery.ready"), goal });
  const storing = indexedDbStorage(place, reader.keepsNothing).then(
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
        delivery: intake(tag.intake, {
          attach: attachFrom((id) => readFile(id, limits.fileBytes)),
          parted: partedIn(place),
        }),
        onTheWay: onTheWayIn(place, patienceMilliseconds),
        alone: async (act) => (sharing ? navigator.locks.request(`${place} delivery`, act) : act()),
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
  const placeInPage = hearPlace();
  const takePicture = pictureFrom(new URL(PICTURE, address).href, {
    wasPassword,
    ofPlace: placeInPage.picture,
  });
  const tab = opened.then(({ openTab }) => openTab(untilThePageEnds));
  if (isPointing) {
    void tab.then(({ useTool }) => useTool(toolsIn(slices)[0].name));
  }
  openFeedback({
    session: () => ({ ...sessionInPage(tab), takePicture }),
    place: placeInPage,
    slices,
    isAnswered: false,
    marksFrames: true,
    settingsOfNoUse: ["reload", "actions", "pageErrors", "failedRequests", "browser"],
    ...(tag.version !== undefined && { version: tag.version }),
    files: { ...pictureLimits, most: ownPictures },
    takesOnePicture: true,
    pictureGaps: word("picture.gaps"),
    takesFocus: isAsked && !isPointing,
    shown,
    ...(opening && { opening }),
  });
}
