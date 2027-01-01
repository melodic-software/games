import type { PersonSession } from "../core/contracts.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import { type CommentsOfPage, storageOfPage } from "../core/storage-of-page.ts";
import { slicesWithoutReader } from "./slices.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { type AroundSession, openWithSession } from "./with-session.ts";

export interface KeptByPage {
  readonly comments: CommentsOfPage;
  readonly commentKinds?: Readonly<Record<string, string>>;
}

const notOfThePage = { point: "hidden", details: "hidden", screenshot: "hidden" } as const;

export function openKeptByPage(
  { comments, commentKinds }: KeptByPage,
  around: AroundSession,
): void {
  const settings = openSettings(
    localSettings({
      screenshots: "on-request",
      controls: notOfThePage,
      ...(commentKinds && { commentKinds }),
    }),
  );
  onSettingsElsewhere(settings.readAgain);
  openWithSession(
    storageOfPage(comments)
      .then((storage) => openSession(storage, settings))
      .then(({ openTab }) => ({ openTab: (closed) => tellsOpened(openTab(closed), comments) })),
    { slices: slicesWithoutReader, hasReplies: false, hasReceiver: false },
    around,
  );
}

function tellsOpened(session: PersonSession, { opened }: CommentsOfPage): PersonSession {
  let last: string | undefined;
  return {
    ...session,
    setWriting(edit) {
      session.setWriting(edit);
      const item = edit?.item;
      if (item?.motivation === "commenting" && item.id !== last) {
        opened?.(item);
      }
      last = item?.id;
    },
  };
}
