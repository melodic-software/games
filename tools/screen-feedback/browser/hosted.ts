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
import { sessionInPage } from "./sessions/in-page.ts";
import { delivery } from "./slices/delivery/delivery.ts";
import { point } from "./slices/point/point.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { onTheWayIn, partedIn } from "./storage/on-the-way.ts";
import { placeOf } from "./storage/what-waits.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/shown-passwords.ts";
import type { Tag } from "./tag.ts";

interface Wish {
  readonly isPointing: boolean;
  readonly isAsked: boolean;
  readonly address: string;
  readonly wasPassword: WasPassword;
}
declare const PICTURE: string;

// Why: the last place is for the picture of the page.
const ownPictures = pictureLimits.most - 1;

/** The tool on a page that is online. The launcher loads it, and calls this once. */
export function openHosted(tag: Tag, { isPointing, isAsked, address, wasPassword }: Wish): void {
  const { repository, target } = tag.intake;
  const place = placeOf(tag.intake);
  // Why: no agent asks for these pictures here, so the person decides on each, unless the page says otherwise.
  const settings = openSettings(localSettings({ screenshots: "on-request", ...tag.settings }));
  const isAutomatic = (): boolean => settings.now().now.screenshots === "automatic";
  onSettingsElsewhere(settings.readAgain);

  const goal = target === undefined ? repository : `${repository} #${target}`;
  const reader = delivery(tag.notice ?? word("delivery.ready", { place: goal }));
  const storing = indexedDbStorage(place, reader.keepsNothing).catch(() => {
    reader.keepsNothing();
    return memoryStorage();
  });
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
          isAutomatic,
        }),
        onTheWay: onTheWayIn(place, patienceMilliseconds),
        // Why: a browser that stores nothing refuses locks as well, and no other window has these comments.
        alone: async (act) => (sharing ? navigator.locks.request(`${place} delivery`, act) : act()),
        changed: reader.tell,
      });
      openTab().open((push) => {
        // Why: another window may have sent what this one could not.
        if (push.type === "session-state" || push.type === "fact") {
          void deliveries.deliver();
        }
      }, new AbortController().signal);
      // Why: many people never come back, and a phone may end a page that is only hidden.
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

  const takePicture = pictureFrom(new URL(PICTURE, address).href, wasPassword);
  const tab = opened.then(({ openTab }) => openTab());
  if (isPointing) {
    void tab.then(({ useTool }) => useTool(point.name));
  }
  openFeedback({
    session: () => ({ ...sessionInPage(tab, tag.version), takePicture }),
    holdWorld: hearPlace(),
    reader: reader.slice(() => void delivering.then(({ tryAgain }) => tryAgain())),
    isAnswered: false,
    marksFrames: true,
    files: { ...pictureLimits, most: ownPictures },
    pictureGaps: word("picture.gaps"),
    takesFocus: isAsked && !isPointing,
  });
}
