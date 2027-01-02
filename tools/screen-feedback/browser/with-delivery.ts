import type { Offered } from "../core/check-request.ts";
import type { Sharing } from "../core/contracts.ts";
import { type Delivery, openDeliveries, patienceMilliseconds } from "../core/deliver.ts";
import { readDeliveredReply } from "../core/delivered-reply.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import type { Given } from "../core/settings.ts";
import { type FromPage, showFromPage } from "./from-page.ts";
import type { LoadCamera } from "./picture/load-picture.ts";
import { delivery, destinationOf } from "./slices/delivery/delivery.ts";
import { slicesWith } from "./slices.ts";
import { indexedDbStorage } from "./storage/indexed-db.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { onTheWayIn } from "./storage/on-the-way.ts";
import { withFallback } from "./storage/with-fallback.ts";
import { word } from "./strings.ts";
import { urlHere } from "./surface/describe.ts";
import { toolNamesIn } from "./tools-in.ts";
import { type AroundSession, openWithSession, untilThePageEnds } from "./with-session.ts";

export type ReadFile = (id: string) => Promise<Uint8Array | undefined>;
export interface Destination {
  readonly destination: string;
  readonly notice?: string;
  readonly version?: string;
  readonly settings?: Given;
  readonly loadCamera?: LoadCamera;
  delivery(readFile: ReadFile): Delivery;
}
interface Around extends AroundSession {
  readonly storageName: string;
  fromPage(offered: Offered): Promise<FromPage>;
}

export function openWithDelivery(given: Destination, around: Around): void {
  const { storageName } = around;
  const { destination, notice = word("delivery.ready"), version, loadCamera } = given;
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
  const ownDelivery = given.delivery((id) => storing.then(({ readFile }) => readFile(id)));
  ownDelivery.onReply?.((reply) => {
    const known = readDeliveredReply({ ...reply });
    void opened.then(({ agent }) => agent.takeReply(known)).catch(reportError);
  });
  const { locks } = navigator as { readonly locks?: LockManager };
  const inOneTab = async <Result>(
    what: string,
    sharing: Sharing | undefined,
    act: () => Promise<Result>,
  ): Promise<Result> => (sharing && locks ? locks.request(`${storageName} ${what}`, act) : act());
  const delivering = Promise.all([storing, opened]).then(([{ sharing }, { openTab, agent }]) => {
    const deliveries = openDeliveries({
      agent,
      delivery: ownDelivery,
      onTheWay: onTheWayIn(storageName, patienceMilliseconds),
      alone: (act) => inOneTab("delivery", sharing, act),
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
  });
  addEventListener("online", () => void delivering.then(({ deliver }) => deliver()));

  const slices = slicesWith(
    shownDelivery.slice(() => void delivering.then(({ tryAgain }) => tryAgain())),
    destinationOf(destination),
  );
  void Promise.all([storing, opened, around.fromPage({ tools: toolNamesIn(slices) })])
    .then(([{ sharing }, { agent }, given]) =>
      inOneTab("page", sharing, () => showFromPage(agent, urlHere(), given)),
    )
    .catch(reportError);
  openWithSession(
    opened,
    {
      slices,
      hasReplies: ownDelivery.onReply !== undefined,
      hasReceiver: true,
      ...(version !== undefined && { version }),
      ...(loadCamera && { loadCamera }),
    },
    around,
  );
}
