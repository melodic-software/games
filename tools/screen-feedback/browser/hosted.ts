import { openDeliveries } from "../core/deliver.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import { intake } from "./deliveries/intake.ts";
import { openFeedback } from "./open-feedback.ts";
import { hearPlace } from "./places/hear-place.ts";
import { sessionInPage } from "./sessions/in-page.ts";
import { delivery } from "./slices/delivery/delivery.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { readTag } from "./tag.ts";

const tag = readTag({ ...document.currentScript?.dataset });
const { repository, target = "" } = tag.intake;
const place = `screen-feedback ${repository} ${target}`.trim();
const settings = openSettings(localSettings(tag.settings));
onSettingsElsewhere(settings.readAgain);

const reader = delivery(tag.notice);
const storing = indexedDbStorage(place).catch(() => {
  reader.keepsNothing();
  return memoryStorage();
});
const opened = storing.then((storage) => openSession(storage, settings, { itemsInBatch: 1 }));
const delivering = opened.then(({ openTab, agent }) => {
  // Why: only a page with a secure address has locks. Without them the service still counts each id once.
  const { locks } = navigator as { readonly locks?: LockManager };
  const deliveries = openDeliveries({
    agent,
    delivery: intake(tag.intake),
    alone: async (act) => (locks ? locks.request(`${place} delivery`, act) : act()),
    changed: reader.tell,
  });
  openTab().open((push) => {
    if (push.type === "session-state" || (push.type === "fact" && push.fact.type === "sent")) {
      void deliveries.deliver();
    }
  }, new AbortController().signal);
  return deliveries;
});
addEventListener("online", () => void delivering.then(({ deliver }) => deliver()));

openFeedback({
  session: () =>
    sessionInPage(
      opened.then(({ openTab }) => openTab()),
      tag.version,
    ),
  holdWorld: hearPlace(),
  reader: reader.slice(() => void delivering.then(({ tryAgain }) => tryAgain())),
  isAnswered: false,
  marksFrames: true,
});
